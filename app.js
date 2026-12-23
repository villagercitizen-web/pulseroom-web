// ==========================================
// PulseRoom - Step 3: 1-on-1 Random Matchmaking (Fixed)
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

const globalChannel = window.__pulseroomGlobalChannel;

function getPairRoomId(idA, idB) {
  return 'pair_' + [idA, idB].sort().join('__');
}

function findAvailablePartner() {
  const ch = window.__pulseroomGlobalChannel;
  if (!ch) return null;
  const state = ch.presenceState();
  const candidates = [];

  for (const [key, metas] of Object.entries(state)) {
    if (key === myGuestId) continue;
    const latest = metas[metas.length - 1];
    if (latest?.looking && !latest?.partner_id) {
      candidates.push(key);
    }
  }

  if (candidates.length === 0) return null;
  return candidates[Math.floor(Math.random() * candidates.length)];
}

function subscribeChannelAsync(channel) {
  return new Promise((resolve) => {
    if (!channel) return resolve(false);
    channel.subscribe((status) => {
      if (status === 'SUBSCRIBED') resolve(true);
      if (
        status === 'CHANNEL_ERROR' ||
        status === 'TIMED_OUT' ||
        status === 'CLOSED'
      ) {
        resolve(false);
      }
    });
  });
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

  const tryMatch = async () => {
    if (!isSearching || partnerId) return;
    const picked = findAvailablePartner();

    if (!picked) {
      window.dispatchEvent(
        new CustomEvent('pulseroom:matching', { detail: { status: 'searching' } })
      );
      matchRetryTimer = setTimeout(tryMatch, 1200);
      return;
    }

    if (myGuestId > picked) {
      matchRetryTimer = setTimeout(tryMatch, 600);
      return;
    }

    const pairRoom = getPairRoomId(myGuestId, picked);
    partnerId = picked;
    isSearching = false;
    await syncPresenceState();

    const ok = await joinRandomChat(pairRoom);
    if (!ok || !roomChannel) {
      partnerId = null;
      isSearching = true;
      await syncPresenceState();
      matchRetryTimer = setTimeout(tryMatch, 1000);
      return;
    }

    await roomChannel.send({
      type: 'broadcast',
      event: 'pair-invite',
      payload: { from: myGuestId, to: picked, roomId: pairRoom }
    });

    window.dispatchEvent(
      new CustomEvent('pulseroom:matched', {
        detail: { partnerId: picked, roomId: pairRoom }
      })
    );
  };

  await tryMatch();
}

async function joinRandomChat(roomId) {
  if (roomChannel) {
    await supabaseClient.removeChannel(roomChannel);
    roomChannel = null;
  }

  roomReady = false;
  currentRoomId = roomId;

  const ch = supabaseClient.channel(`room_${roomId}`, {
    config: { broadcast: { self: false, ack: true } }
  });

  ch.on('broadcast', { event: 'pair-invite' }, async ({ payload }) => {
    if (payload?.to !== myGuestId) return;
    if (partnerId && partnerId !== payload.from) return;

    if (matchRetryTimer) {
      clearTimeout(matchRetryTimer);
      matchRetryTimer = null;
    }

    partnerId = payload.from;
    isSearching = false;
    await syncPresenceState();

    if (currentRoomId !== payload.roomId) {
      await joinRandomChat(payload.roomId);
    }

    window.dispatchEvent(
      new CustomEvent('pulseroom:matched', {
        detail: { partnerId, roomId: payload.roomId }
      })
    );
  })
    .on('broadcast', { event: 'partner-left' }, async ({ payload }) => {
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
    });

  roomChannel = ch;
  const subscribed = await subscribeChannelAsync(ch);
  roomReady = subscribed;
  return subscribed;
}

async function sendMessage(text) {
  if (!roomChannel || !roomReady || !partnerId || !text.trim()) return false;
  const res = await roomChannel.send({
    type: 'broadcast',
    event: 'chat-message',
    payload: {
      sender: myGuestId,
      to: partnerId,
      text: text.trim(),
      time: new Date().toISOString()
    }
  });
  return res === 'ok';
}

async function leaveAndWipeChat({ keepSearching = false } = {}) {
  if (matchRetryTimer) {
    clearTimeout(matchRetryTimer);
    matchRetryTimer = null;
  }

  if (roomChannel && partnerId && roomReady) {
    try {
      await roomChannel.send({
        type: 'broadcast',
        event: 'partner-left',
        payload: { from: myGuestId, to: partnerId }
      });
    } catch (_) {}
  }

  if (roomChannel) {
    await supabaseClient.removeChannel(roomChannel);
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
