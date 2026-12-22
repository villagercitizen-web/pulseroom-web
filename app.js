// ==========================================
// PulseRoom - Step 3: Guest Mode & Random Chat
// ==========================================

// 1. Tomar Supabase Project URL ar Publishable/Anon Key ekhane bosao
// Project URL dekhte hobe: https://<project-ref>.supabase.co
const SUPABASE_URL = 'https://ofdrxnqjstkswbtulkbl.supabase.co';
const SUPABASE_ANON_KEY = 'sb_publishable_JnM5Pwg07t7hz1LxAwZD7Q_C0bOj0Pp';

const supabaseClient = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
// 2. Guest-er jonno temporary random ID toiri
let myGuestId = 'guest_' + Math.random().toString(36).substring(2, 10);
let currentRoomId = null;
let roomChannel = null;

// 3. Global Presence (Online koyjon ache seta gonar jonno)
// 3. Global Presence (Online koyjon ache seta gonar jonno)
const globalChannel = supabaseClient.channel('global-presence', {
  config: { presence: { key: myGuestId } }
});

function updateOnlineCount() {
  const state = globalChannel.presenceState();
  const onlineCount = Object.keys(state).length;
  console.log('Total Online:', onlineCount);
  const el = document.getElementById('onlineCount');
  if (el) el.textContent = `${onlineCount} online`;
}

globalChannel
  .on('presence', { event: 'sync' }, updateOnlineCount)
  .subscribe(async (status) => {
    if (status === 'SUBSCRIBED') {
      await globalChannel.track({ user_id: myGuestId, role: 'guest' });
      updateOnlineCount();
    }
  });
// 4. Random Room-e Join kora (Text-Only Broadcast)
function joinRandomChat(roomId) {
  currentRoomId = roomId;

  roomChannel = supabaseClient.channel(`room_${roomId}`, {
    config: { broadcast: { self: true } }
  });

  roomChannel
    .on('broadcast', { event: 'chat-message' }, (payload) => {
      console.log('New message:', payload.payload);
    })
    .subscribe();
}

// 5. Message Pathano
async function sendMessage(text) {
  if (!roomChannel || !text.trim()) return;
  await roomChannel.send({
    type: 'broadcast',
    event: 'chat-message',
    payload: { sender: myGuestId, text: text, time: new Date().toISOString() }
  });
}

// 6. Auto-Delete & Leave (Next / Close click korle)
async function leaveAndWipeChat() {
  if (roomChannel) {
    await supabaseClient.removeChannel(roomChannel);
    roomChannel = null;
  }
  currentRoomId = null;
  console.log('Chat ended & wiped from memory!');
}

window.addEventListener('beforeunload', () => {
  leaveAndWipeChat();
});
