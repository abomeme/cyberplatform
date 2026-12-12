import { createClient } from '@supabase/supabase-js';
import { User, ForumPost, AuditLog } from '../types';

let supabaseClient: any = null;

export function getSupabase() {
  if (supabaseClient) return supabaseClient;
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_ANON_KEY;
  if (url && key) {
    try {
      supabaseClient = createClient(url, key, {
        auth: {
          persistSession: false,
        },
      });
      return supabaseClient;
    } catch (err) {
      console.error('Failed to initialize Supabase client:', err);
    }
  }
  return null;
}

export const SUPABASE_SETUP_SQL = `
-- 1. Create Profiles/Accounts Table
CREATE TABLE IF NOT EXISTS profiles (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  email TEXT UNIQUE NOT NULL,
  phone TEXT,
  role TEXT DEFAULT 'Student',
  points INTEGER DEFAULT 100,
  completed_lessons JSONB DEFAULT '[]'::jsonb,
  solved_labs JSONB DEFAULT '[]'::jsonb,
  badges JSONB DEFAULT '[]'::jsonb,
  joined_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
  completed_daily_challenges JSONB DEFAULT '[]'::jsonb,
  password TEXT
);

-- 2. Create Forum Posts Table
CREATE TABLE IF NOT EXISTS forum_posts (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  content TEXT NOT NULL,
  author JSONB NOT NULL,
  category TEXT NOT NULL,
  upvotes INTEGER DEFAULT 0,
  replies_count INTEGER DEFAULT 0,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
  replies JSONB DEFAULT '[]'::jsonb
);

-- 3. Create Audit Logs Table
CREATE TABLE IF NOT EXISTS audit_logs (
  id TEXT PRIMARY KEY,
  user_id TEXT,
  user_name TEXT,
  user_role TEXT,
  action TEXT NOT NULL,
  details TEXT,
  ip_address TEXT,
  timestamp TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- Enable RLS and define simple public access rules for ease of use in sandbox
ALTER TABLE profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE forum_posts ENABLE ROW LEVEL SECURITY;
ALTER TABLE audit_logs ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Allow public select profiles" ON profiles FOR SELECT USING (true);
CREATE POLICY "Allow public insert profiles" ON profiles FOR INSERT WITH CHECK (true);
CREATE POLICY "Allow public update profiles" ON profiles FOR UPDATE USING (true);

CREATE POLICY "Allow public select forum_posts" ON forum_posts FOR SELECT USING (true);
CREATE POLICY "Allow public insert forum_posts" ON forum_posts FOR INSERT WITH CHECK (true);
CREATE POLICY "Allow public update forum_posts" ON forum_posts FOR UPDATE USING (true);

CREATE POLICY "Allow public select audit_logs" ON audit_logs FOR SELECT USING (true);
CREATE POLICY "Allow public insert audit_logs" ON audit_logs FOR INSERT WITH CHECK (true);
`;

// Checker state to alert the developer if tables are missing or there's an error
export let supabaseConnectionStatus = {
  isConfigured: false,
  isConnected: false,
  tablesCreated: false,
  error: null as string | null,
};

// Test connection and auto-detect configuration
export async function checkSupabaseConnection() {
  const client = getSupabase();
  if (!client) {
    supabaseConnectionStatus.isConfigured = false;
    supabaseConnectionStatus.isConnected = false;
    return false;
  }

  supabaseConnectionStatus.isConfigured = true;
  try {
    // Try to query the profiles table to see if it exists
    const { data, error } = await client.from('profiles').select('id').limit(1);
    if (error) {
      if (error.code === '42P01') {
        // Table does not exist
        supabaseConnectionStatus.isConnected = true;
        supabaseConnectionStatus.tablesCreated = false;
        supabaseConnectionStatus.error = 'تنبيه: لم يتم العثور على الجداول المطلوبة في قاعدة بيانات Supabase. يرجى تشغيل سكربت تهيئة SQL.';
      } else {
        supabaseConnectionStatus.isConnected = false;
        supabaseConnectionStatus.error = error.message;
      }
      return false;
    }

    supabaseConnectionStatus.isConnected = true;
    supabaseConnectionStatus.tablesCreated = true;
    supabaseConnectionStatus.error = null;
    return true;
  } catch (err: any) {
    supabaseConnectionStatus.isConnected = false;
    supabaseConnectionStatus.error = err.message || String(err);
    return false;
  }
}

// ---------------- USER PROFILE DATA PERSISTENCE ----------------

export async function fetchAccountsFromSupabase(): Promise<Record<string, User & { password?: string }> | null> {
  const client = getSupabase();
  if (!client) return null;

  try {
    const { data, error } = await client.from('profiles').select('*');
    if (error) {
      console.warn('Supabase profiles query error, falling back to local file:', error.message);
      return null;
    }

    const accounts: Record<string, User & { password?: string }> = {};
    if (data) {
      data.forEach((row: any) => {
        const emailKey = row.email.toLowerCase().trim();
        accounts[emailKey] = {
          id: row.id,
          name: row.name,
          email: row.email,
          phone: row.phone,
          role: row.role,
          points: row.points,
          completedLessons: Array.isArray(row.completed_lessons) ? row.completed_lessons : [],
          solvedLabs: Array.isArray(row.solved_labs) ? row.solved_labs : [],
          badges: Array.isArray(row.badges) ? row.badges : [],
          joinedAt: row.joined_at,
          completedDailyChallenges: Array.isArray(row.completed_daily_challenges) ? row.completed_daily_challenges : [],
          password: row.password,
        };
      });
    }
    return accounts;
  } catch (err) {
    console.error('Error fetching profiles from Supabase:', err);
    return null;
  }
}

export async function saveProfileToSupabase(user: User & { password?: string }): Promise<boolean> {
  const client = getSupabase();
  if (!client) return false;

  try {
    const dbRow = {
      id: user.id,
      name: user.name,
      email: user.email.toLowerCase().trim(),
      phone: user.phone || null,
      role: user.role,
      points: user.points,
      completed_lessons: user.completedLessons || [],
      solved_labs: user.solvedLabs || [],
      badges: user.badges || [],
      joined_at: user.joinedAt || new Date().toISOString(),
      completed_daily_challenges: user.completedDailyChallenges || [],
      password: user.password || 'password123',
    };

    const { error } = await client.from('profiles').upsert(dbRow, { onConflict: 'id' });
    if (error) {
      console.error('Error saving profile to Supabase:', error.message);
      return false;
    }
    return true;
  } catch (err) {
    console.error('Supabase profile save exception:', err);
    return false;
  }
}

// ---------------- FORUM POSTS PERSISTENCE ----------------

export async function fetchForumPostsFromSupabase(): Promise<ForumPost[] | null> {
  const client = getSupabase();
  if (!client) return null;

  try {
    const { data, error } = await client
      .from('forum_posts')
      .select('*')
      .order('created_at', { ascending: false });

    if (error) {
      console.warn('Supabase forum posts query error, falling back to local file:', error.message);
      return null;
    }

    if (data) {
      return data.map((row: any) => ({
        id: row.id,
        title: row.title,
        content: row.content,
        author: row.author,
        category: row.category,
        upvotes: row.upvotes,
        repliesCount: row.replies_count,
        createdAt: row.created_at,
        replies: Array.isArray(row.replies) ? row.replies : [],
      }));
    }
    return [];
  } catch (err) {
    console.error('Error fetching forum posts from Supabase:', err);
    return null;
  }
}

export async function saveForumPostToSupabase(post: ForumPost): Promise<boolean> {
  const client = getSupabase();
  if (!client) return false;

  try {
    const dbRow = {
      id: post.id,
      title: post.title,
      content: post.content,
      author: post.author,
      category: post.category,
      upvotes: post.upvotes,
      replies_count: post.repliesCount,
      created_at: post.createdAt || new Date().toISOString(),
      replies: post.replies || [],
    };

    const { error } = await client.from('forum_posts').upsert(dbRow, { onConflict: 'id' });
    if (error) {
      console.error('Error saving forum post to Supabase:', error.message);
      return false;
    }
    return true;
  } catch (err) {
    console.error('Supabase forum save exception:', err);
    return false;
  }
}

// ---------------- AUDIT LOGS PERSISTENCE ----------------

export async function fetchAuditLogsFromSupabase(): Promise<AuditLog[] | null> {
  const client = getSupabase();
  if (!client) return null;

  try {
    const { data, error } = await client
      .from('audit_logs')
      .select('*')
      .order('timestamp', { ascending: false });

    if (error) {
      console.warn('Supabase audit logs query error, falling back to local file:', error.message);
      return null;
    }

    if (data) {
      return data.map((row: any) => ({
        id: row.id,
        userId: row.user_id,
        userName: row.user_name,
        userRole: row.user_role,
        action: row.action,
        details: row.details,
        ipAddress: row.ip_address,
        timestamp: row.timestamp,
      }));
    }
    return [];
  } catch (err) {
    console.error('Error fetching audit logs from Supabase:', err);
    return null;
  }
}

export async function saveAuditLogToSupabase(log: AuditLog): Promise<boolean> {
  const client = getSupabase();
  if (!client) return false;

  try {
    const dbRow = {
      id: log.id,
      user_id: log.userId,
      user_name: log.userName,
      user_role: log.userRole,
      action: log.action,
      details: log.details,
      ip_address: log.ipAddress || '127.0.0.1',
      timestamp: log.timestamp || new Date().toISOString(),
    };

    const { error } = await client.from('audit_logs').upsert(dbRow, { onConflict: 'id' });
    if (error) {
      console.error('Error saving audit log to Supabase:', error.message);
      return false;
    }
    return true;
  } catch (err) {
    console.error('Supabase audit save exception:', err);
    return false;
  }
}
