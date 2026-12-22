// ==========================================
// PulseRoom - Step 4: Auth, Profile & Friends
// ==========================================

// 1. Sign Up / Login (Email + Password)
async function signUpUser(email, password, username) {
  const { data, error } = await supabaseClient.auth.signUp({ email, password });
  if (error) return console.error('Sign up error:', error.message);

  if (data.user) {
    // profiles table-e row toiri (default public)
    const { error: profileErr } = await supabaseClient.from('profiles').insert({
      id: data.user.id,
      username: username.toLowerCase(),
      display_name: username,
      is_public: true
    });
    if (profileErr) console.error('Profile error:', profileErr.message);
  }
  console.log('Signed up! Check email if confirmation is enabled.');
}

async function loginUser(email, password) {
  const { data, error } = await supabaseClient.auth.signInWithPassword({ email, password });
  if (error) return console.error('Login error:', error.message);
  console.log('Logged in as:', data.user.email);
}

async function logoutUser() {
  await supabaseClient.auth.signOut();
  console.log('Logged out.');
}

// 2. Profile Public / Private Toggle
async function setProfileVisibility(isPublic) {
  const { data: { user } } = await supabaseClient.auth.getUser();
  if (!user) return console.log('Login lagbe!');

  const { error } = await supabaseClient
    .from('profiles')
    .update({ is_public: isPublic })
    .eq('id', user.id);

  if (error) return console.error('Visibility update error:', error.message);
  console.log('Profile visibility updated:', isPublic ? 'Public' : 'Private');
}

// 3. Friend Request Pathano (Chat-er majhe Add Friend dile)
async function sendFriendRequest(receiverId) {
  const { data: { user } } = await supabaseClient.auth.getUser();
  if (!user) return console.log('Friend request pathate login koro!');

  const { error } = await supabaseClient.from('friend_requests').insert({
    sender_id: user.id,
    receiver_id: receiverId,
    status: 'pending'
  });

  if (error) return console.error('Request error:', error.message);
  console.log('Friend request sent!');
}

// 4. Friend Request Accept / Decline Kora
async function respondFriendRequest(requestId, action) {
  // action: 'accepted' ba 'declined'
  const { error } = await supabaseClient
    .from('friend_requests')
    .update({ status: action })
    .eq('id', requestId);

  if (error) return console.error('Response error:', error.message);
  console.log('Request updated:', action);
}

// 5. Saved Friend-er Sathe Private DM Pathano (Link / Text)
async function sendFriendDM(receiverId, content, mediaUrl = null) {
  const { data: { user } } = await supabaseClient.auth.getUser();
  if (!user) return console.log('DM pathate login koro!');

  const isLink = /https?:\/\/\S+/i.test(content || '');

  const { error } = await supabaseClient.from('direct_messages').insert({
    sender_id: user.id,
    receiver_id: receiverId,
    content: content,
    media_url: mediaUrl,
    is_link: isLink
  });

  if (error) return console.error('DM error:', error.message);
  console.log('DM sent!');
}