// ==========================================
// PulseRoom - Step 3: 1-on-1 Random Matchmaking (Lobby Handshake)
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
let roomReady = false;
let partnerId = null;
let isSearching = false;
let matchRetryTimer = null;
let globalSubscribed = false;
let lobbyChannel = null;
let lobbyReady = false;

function createMsgId() {
  return 'm_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 7);
}

function renderOnlineCount(channel) {
  if (!channel) return;
  const state = channel.presenceState();
  const onlineCount = Object.keys(state).length;
  const el = document.getElementById('onlineCount');
  if (el) el.textContent = `${onlineCount} online`;
  window.dispatchEvent(
    new CustomEvent('pulseroom:presence', { detail: { count: onlineCount } })
  );
}

async function syncPresenceState() {
  const ch = window.__pulseroomGlobalChannel;
  if (!ch || !globalSubscribed) return;
  await ch.track({
    user_id: myGuestId,
    role: 'guest',
    looking: isSearching,
    partner_id: partnerId
  });
}

if (!window.__pulseroomGlobalChannel) {
  const ch = supabaseClient.channel('global-presence', {
    config: { presence: { key: myGuestId } }
  });

  window.__pulseroomGlobalChannel = ch;

  ch.on('presence', { event: 'sync' }, () => renderOnlineCount(ch));

  ch.subscribe(async (status) => {
    if (status === 'SUBSCRIBED') {
      globalSubscribed = true;
      await syncPresenceState();
      renderOnlineCount(ch);
    }
  });
}

function getPairRoomId(idA, idB) {
  return 'pair_' + [idA, idB].sort().join('__');
}

function subscribeChannelAsync(channel) {
  return new Promise((resolve) => {
    if (!channel) return resolve(false);
    let settled = false;
    const timer = setTimeout(() => {
      if (!settled) {
        settled = true;
        resolve(false);
      }
    }, 6000);

    channel.subscribe((status) => {
      if (status === 'SUBSCRIBED' && !settled) {
        settled = true;
        clearTimeout(timer);
        resolve(true);
      } else if (
        (status === 'CHANNEL_ERROR' ||
          status === 'TIMED_OUT' ||
          status === 'CLOSED') &&
        !settled
      ) {
        settled = true;
        clearTimeout(timer);
        resolve(false);
      }
    });
  });
}

async function ensureLobbyChannel() {
  if (lobbyChannel && lobbyReady) return lobbyChannel;

  if (lobbyChannel) {
    try {
      await supabaseClient.removeChannel(lobbyChannel);
    } catch (_) {}
    lobbyChannel = null;
    lobbyReady = false;
  }

  const ch = supabaseClient.channel('match-lobby', {
    config: { broadcast: { self: false } }
  });

  ch.on('broadcast', { event: 'looking' }, async ({ payload }) => {
    if (!isSearching || partnerId) return;
    if (!payload?.from || payload.from === myGuestId) return;

    const pairRoom = getPairRoomId(myGuestId, payload.from);
    partnerId = payload.from;
    isSearching = false;
    await syncPresenceState();

    const ok = await joinRandomChat(pairRoom);
    if (!ok) {
      partnerId = null;
      isSearching = true;
      await syncPresenceState();
      return;
    }

    await ch.send({
      type: 'broadcast',
      event: 'pair-accept',
      payload: { from: myGuestId, to: payload.from, roomId: pairRoom }
    });

    window.dispatchEvent(
      new CustomEvent('pulseroom:matched', {
        detail: { partnerId: payload.from, roomId: pairRoom }
      })
    );
  }).on('broadcast', { event: 'pair-accept' }, async ({ payload }) => {
    if (!isSearching || partnerId) return;
    if (!payload || payload.to !== myGuestId || !payload.from) return;

    if (matchRetryTimer) {
      clearTimeout(matchRetryTimer);
      matchRetryTimer = null;
    }

    partnerId = payload.from;
    isSearching = false;
    await syncPresenceState();

    const ok = await joinRandomChat(payload.roomId);
    if (!ok) {
      partnerId = null;
      isSearching = true;
      await syncPresenceState();
      return;
    }

    window.dispatchEvent(
      new CustomEvent('pulseroom:matched', {
        detail: { partnerId: payload.from, roomId: payload.roomId }
      })
    );
  });

  lobbyChannel = ch;
  lobbyReady = await subscribeChannelAsync(ch);
  return lobbyReady ? lobbyChannel : null;
}

async function startRandomMatch() {
  if (matchRetryTimer) {
    clearTimeout(matchRetryTimer);
    matchRetryTimer = null;
  }

  if (roomChannel) {
    await leaveAndWipeChat({ keepSearching: false });
  }

  isSearching = true;
  partnerId = null;
  await syncPresenceState();

  const ch = await ensureLobbyChannel();
  if (!ch) {
    window.dispatchEvent(
      new CustomEvent('pulseroom:matching', { detail: { status: 'error' } })
    );
    return;
  }

  const announce = async () => {
    if (!isSearching || partnerId || !lobbyChannel || !lobbyReady) return;
    window.dispatchEvent(
      new CustomEvent('pulseroom:matching', { detail: { status: 'searching' } })
    );
    await lobbyChannel.send({
      type: 'broadcast',
      event: 'looking',
      payload: { from: myGuestId, time: Date.now() }
    });
    matchRetryTimer = setTimeout(announce, 1500);
  };

  await announce();
}

async function joinRandomChat(roomId) {
  if (roomChannel) {
    try {
      await supabaseClient.removeChannel(roomChannel);
    } catch (_) {}
    roomChannel = null;
  }

  roomReady = false;
  currentRoomId = roomId;

  const ch = supabaseClient.channel(`room_${roomId}`, {
    config: { broadcast: { self: false } }
  });

  ch.on('broadcast', { event: 'partner-left' }, async ({ payload }) => {
    if (payload?.from === partnerId) {
      await leaveAndWipeChat({ keepSearching: false });
      window.dispatchEvent(new CustomEvent('pulseroom:partner_left'));
    }
  })
    .on('broadcast', { event: 'chat-message' }, ({ payload }) => {
      if (!payload || payload.sender === myGuestId) return;
      if (partnerId && payload.sender !== partnerId) return;
      window.dispatchEvent(
        new CustomEvent('pulseroom:message', { detail: payload })
      );
    })
    .on('broadcast', { event: 'typing' }, ({ payload }) => {
      if (!payload || payload.sender === myGuestId) return;
      if (partnerId && payload.sender !== partnerId) return;
      window.dispatchEvent(
        new CustomEvent('pulseroom:typing', { detail: payload })
      );
    })
    .on('broadcast', { event: 'reaction' }, ({ payload }) => {
      if (!payload || payload.sender === myGuestId) return;
      if (partnerId && payload.sender !== partnerId) return;
      window.dispatchEvent(
        new CustomEvent('pulseroom:reaction', { detail: payload })
      );
    });

  roomChannel = ch;
  const subscribed = await subscribeChannelAsync(ch);
  roomReady = subscribed;
  return subscribed;
}

async function sendMessage(text) {
  if (!roomChannel || !roomReady || !partnerId || !text.trim()) return null;
  const payload = {
    msgId: createMsgId(),
    sender: myGuestId,
    to: partnerId,
    text: text.trim(),
    time: new Date().toISOString()
  };
  const res = await roomChannel.send({
    type: 'broadcast',
    event: 'chat-message',
    payload
  });
  const ok = res === 'ok' || res === undefined;
  return ok ? payload : null;
}

async function sendTypingState(isTyping) {
  if (!roomChannel || !roomReady || !partnerId) return false;
  const res = await roomChannel.send({
    type: 'broadcast',
    event: 'typing',
    payload: {
      sender: myGuestId,
      to: partnerId,
      isTyping: Boolean(isTyping)
    }
  });
  return res === 'ok' || res === undefined;
}

async function sendMessageReaction(msgId, emoji) {
  if (!roomChannel || !roomReady || !partnerId || !msgId || !emoji) return false;
  const res = await roomChannel.send({
    type: 'broadcast',
    event: 'reaction',
    payload: {
      sender: myGuestId,
      to: partnerId,
      msgId,
      emoji
    }
  });
  return res === 'ok' || res === undefined;
}

async function leaveAndWipeChat({ keepSearching = false } = {}) {
  if (matchRetryTimer) {
    clearTimeout(matchRetryTimer);
    matchRetryTimer = null;
  }

  if (roomChannel && partnerId && roomReady) {
    try {
      await sendTypingState(false);
      await roomChannel.send({
        type: 'broadcast',
        event: 'partner-left',
        payload: { from: myGuestId, to: partnerId }
      });
    } catch (_) {}
  }

  if (roomChannel) {
    try {
      await supabaseClient.removeChannel(roomChannel);
    } catch (_) {}
    roomChannel = null;
  }

  roomReady = false;
  currentRoomId = null;
  partnerId = null;
  isSearching = keepSearching;
  await syncPresenceState();
}

window.addEventListener('beforeunload', () => {
  if (roomChannel) {
    supabaseClient.removeChannel(roomChannel);
    roomChannel = null;
  }
});
