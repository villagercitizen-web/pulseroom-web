// ==========================================
// PulseRoom - Auth & Profile Helpers
// ==========================================

function getSupabase() {
  const client = window.__pulseroomSupabase || window.supabaseClient;
  if (!client) {
    throw new Error('Supabase client is not initialized yet.');
  }
  return client;
}

function emitAuthEvent(type, detail = {}) {
  window.dispatchEvent(new CustomEvent(`pulseroom:auth:${type}`, { detail }));
}

async function signUpUser(email, password, username) {
  const supabase = getSupabase();
  const cleanEmail = (email || '').trim();
  const cleanUsername = (username || '').trim().toLowerCase();

  if (!cleanEmail || !password || !cleanUsername) {
    console.error('Sign up error: email, password, and username are required.');
    return null;
  }

  const { data, error } = await supabase.auth.signUp({
    email: cleanEmail,
    password,
    options: {
      data: { username: cleanUsername }
    }
  });

  if (error) {
    console.error('Sign up error:', error.message);
    emitAuthEvent('error', { action: 'signup', message: error.message });
    return null;
  }

  if (data.user && data.session) {
    const { error: profileErr } = await supabase
      .from('profiles')
      .upsert(
        {
          id: data.user.id,
          username: cleanUsername,
          display_name: (username || '').trim(),
          is_public: true
        },
        { onConflict: 'id' }
      );

    if (profileErr) {
      console.warn('Profile upsert note:', profileErr.message);
    }
  }

  emitAuthEvent('signup', { user: data.user || null });
  return data.user || null;
}

async function loginUser(email, password) {
  const supabase = getSupabase();
  const { data, error } = await supabase.auth.signInWithPassword({
    email: (email || '').trim(),
    password
  });

  if (error) {
    console.error('Login error:', error.message);
    emitAuthEvent('error', { action: 'login', message: error.message });
    return null;
  }

  emitAuthEvent('login', { user: data.user });
  return data.user;
}

async function logoutUser() {
  const supabase = getSupabase();
  const { error } = await supabase.auth.signOut();
  if (error) {
    console.error('Logout error:', error.message);
    return false;
  }
  emitAuthEvent('logout', {});
  return true;
}

async function getCurrentUser() {
  const supabase = getSupabase();
  const { data: sessData } = await supabase.auth.getSession();
  if (!sessData?.session) return null;
  const { data, error } = await supabase.auth.getUser();
  if (error) return null;
  return data.user || null;
}

(() => {
  try {
    const supabase = getSupabase();
    supabase.auth.onAuthStateChange((event, session) => {
      emitAuthEvent('state_change', {
        event,
        session,
        user: session?.user || null
      });
    });
  } catch (err) {
    console.warn('Auth listener skipped:', err.message);
  }
})();
