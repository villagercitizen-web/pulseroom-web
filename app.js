// ==========================================
// PulseRoom - Step 3: Guest Mode & Random Chat
// ==========================================

const SUPABASE_URL = 'https://ofdrxnqjstkswbtulkbl.supabase.co';
const SUPABASE_ANON_KEY = 'sb_publishable_JnM5Pwg07t7hz1LxAwZD7Q_C0bOj0Pp';

const supabaseClient =
  window.__pulseroomSupabase ||
  (window.__pulseroomSupabase = window.supabase.createClient(
    SUPABASE_URL,
    SUPABASE_ANON_KEY
  ));

const myGuestId =
  window.__pulseroomGuestId ||
  (window.__pulseroomGuestId =
    'guest_' + Math.random().toString(36).substring(2, 10));

let currentRoomId = null;
let roomChannel = null;
let globalChannel = null;

function updateOnlineCount(channel) {
  if (!channel) return;
  const state = channel.presenceState();
  const onlineCount = Object.keys(state).length;
  console.log('Total Online:', onlineCount);
  const el = document.getElementById('onlineCount');
  if (el) el.textContent = `${onlineCount} online`;
}

async function initGlobalPresence() {
  if (window.__pulseroomPresenceInit) return;
  window.__pulseroomPresenceInit = true;

  if (window.__pulseroomGlobalChannel) {
    try {
      await supabaseClient.removeChannel(window.__pulseroomGlobalChannel);
    } catch (_) {}
    window.__pulseroomGlobalChannel = null;
  }

  const ch = supabaseClient.channel('global-presence', {
    config: { presence: { key: myGuestId } }
  });

  window.__pulseroomGlobalChannel = ch;
  globalChannel = ch;

  ch.on('presence', { event: 'sync' }, () => updateOnlineCount(ch));

  ch.subscribe(async (status) => {
    if (status === 'SUBSCRIBED') {
      await ch.track({ user_id: myGuestId, role: 'guest' });
      updateOnlineCount(ch);
    }
  });
}

initGlobalPresence();

// Random Room-e Join kora (Text-Only Broadcast)
async function joinRandomChat(roomId) {
  if (roomChannel) {
    await supabaseClient.removeChannel(roomChannel);
    roomChannel = null;
  }

  currentRoomId = roomId;

  roomChannel = supabaseClient.channel(`room_${roomId}`, {
    config: { broadcast: { self: true } }
  });

  roomChannel
    .on('broadcast', { event: 'chat-message' }, (payload) => {
      console.log('New message:', payload.payload);
      window.dispatchEvent(
        new CustomEvent('pulseroom:message', { detail: payload.payload })
      );
    })
    .subscribe();
}

// Message Pathano
async function sendMessage(text) {
  if (!roomChannel || !text.trim()) return;
  await roomChannel.send({
    type: 'broadcast',
    event: 'chat-message',
    payload: {
      sender: myGuestId,
      text: text.trim(),
      time: new Date().toISOString()
    }
  });
}

// Auto-Delete & Leave (Next / Close click korle)
async function leaveAndWipeChat() {
  if (roomChannel) {
    await supabaseClient.removeChannel(roomChannel);
    roomChannel = null;
  }
  currentRoomId = null;
  console.log('Chat ended & wiped from memory!');
}

window.addEventListener('beforeunload', () => {
  if (roomChannel) {
    supabaseClient.removeChannel(roomChannel);
    roomChannel = null;
  }
});
