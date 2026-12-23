// ==========================================
// PulseRoom - Step 4: Auth, Profile & Friends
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

function isSafeUrl(url) {
  if (!url) return true;
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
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

  console.log('Signed up! Check email if confirmation is enabled.');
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

  console.log('Logged in as:', data.user.email);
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
  console.log('Logged out.');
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

async function setProfileVisibility(isPublic) {
  const supabase = getSupabase();
  const user = await getCurrentUser();
  if (!user) {
    console.log('Login lagbe!');
    return false;
  }

  const { error } = await supabase
    .from('profiles')
    .update({ is_public: Boolean(isPublic) })
    .eq('id', user.id);

  if (error) {
    console.error('Visibility update error:', error.message);
    return false;
  }

  console.log('Profile visibility updated:', isPublic ? 'Public' : 'Private');
  emitAuthEvent('visibility', { isPublic: Boolean(isPublic) });
  return true;
}

async function sendFriendRequest(receiverId) {
  const supabase = getSupabase();
  const user = await getCurrentUser();
  if (!user) {
    console.log('Friend request pathate login koro!');
    return false;
  }

  if (!receiverId || receiverId === user.id) {
    console.error('Request error: invalid receiverId.');
    return false;
  }

  // Check if either direction already exists
  const { data: existing } = await supabase
    .from('friend_requests')
    .select('id, status, sender_id, receiver_id')
    .or(
      `and(sender_id.eq.${user.id},receiver_id.eq.${receiverId}),and(sender_id.eq.${receiverId},receiver_id.eq.${user.id})`
    )
    .limit(1);

  if (existing && existing.length > 0) {
    const row = existing[0];
    if (row.receiver_id === user.id && row.status === 'pending') {
      const { error: accErr } = await supabase
        .from('friend_requests')
        .update({ status: 'accepted' })
        .eq('id', row.id)
        .eq('receiver_id', user.id);
      if (!accErr) {
        emitAuthEvent('friend_request_updated', { requestId: row.id, action: 'accepted' });
        return true;
      }
    }
    return false;
  }

  const { error } = await supabase.from('friend_requests').insert({
    sender_id: user.id,
    receiver_id: receiverId,
    status: 'pending'
  });

  if (error) {
    console.error('Request error:', error.message);
    return false;
  }

  console.log('Friend request sent!');
  emitAuthEvent('friend_request_sent', { receiverId });
  return true;
}

async function respondFriendRequest(requestId, action) {
  const supabase = getSupabase();
  const user = await getCurrentUser();
  if (!user) {
    console.log('Login lagbe!');
    return false;
  }

  if (!['accepted', 'declined'].includes(action)) {
    console.error('Response error: action must be "accepted" or "declined".');
    return false;
  }

  const { error } = await supabase
    .from('friend_requests')
    .update({ status: action })
    .eq('id', requestId)
    .eq('receiver_id', user.id);

  if (error) {
    console.error('Response error:', error.message);
    return false;
  }

  console.log('Request updated:', action);
  emitAuthEvent('friend_request_updated', { requestId, action });
  return true;
}

async function sendFriendDM(receiverId, content, mediaUrl = null) {
  const supabase = getSupabase();
  const user = await getCurrentUser();
  if (!user) {
    console.log('DM pathate login koro!');
    return false;
  }

  const cleanContent = (content || '').trim();
  if (!receiverId || (!cleanContent && !mediaUrl)) {
    console.error('DM error: receiverId and content or mediaUrl required.');
    return false;
  }

  if (!isSafeUrl(mediaUrl)) {
    console.error('DM error: unsafe mediaUrl protocol.');
    return false;
  }

  const isLink = /(https?:\/\/\S+|www\.\S+)/i.test(cleanContent) || Boolean(mediaUrl);

  const { error } = await supabase.from('direct_messages').insert({
    sender_id: user.id,
    receiver_id: receiverId,
    content: cleanContent,
    media_url: mediaUrl,
    is_link: isLink
  });

  if (error) {
    console.error('DM error:', error.message);
    return false;
  }

  console.log('DM sent!');
  emitAuthEvent('dm_sent', { receiverId, isLink });
  return true;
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
