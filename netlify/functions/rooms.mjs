import { getStore } from '@netlify/blobs';

/* =========================================================
   1. BIG TWO RULES & CONSTANTS (MATCHES CLIENT ENGINE)
   ========================================================= */
const RANKS = ['3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K', 'A', '2'];
const SUITS = ['♦', '♣', '♥', '♠'];
const DEFAULT_AI_NAMES = ['你', '電腦 大雄', '電腦 阿強', '電腦 細妹'];
const DEFAULT_AI_AVATARS = ['😎', '🦁', '🤖', '🦊'];
const HUMAN_AVATARS = ['😎', '🐯', '🐼', '🦄'];

const FIVE_TYPE_RANK = {
  straight: 1,
  flush: 2,
  fullhouse: 3,
  four: 4,
  straightflush: 5
};

const STORE_NAME = 'bigtwo-rooms-v1';
const LOBBY_KEY = 'lobby:index';
const ROOM_TTL_MS = 2 * 60 * 60 * 1000; // 2 hours

function cardFromVal(val) {
  const v = Math.max(0, Math.min(51, Number(val) || 0));
  const r = Math.floor(v / 4);
  const s = v % 4;
  return { id: `${r}_${s}`, rank: r, suit: s, label: RANKS[r], suitSymbol: SUITS[s], val: v };
}

function createDeck() {
  const deck = [];
  for (let v = 0; v < 52; v++) deck.push(cardFromVal(v));
  return deck;
}

function shuffleDeck(deck) {
  const arr = [...deck];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

function sortCards(cards) {
  return [...(cards || [])].sort((a, b) => a.val - b.val);
}

function evaluateStraight(sortedByRank) {
  const r = sortedByRank.map(c => c.rank);
  if (r[4] - r[0] === 4 && new Set(r).size === 5 && r[4] <= 11) {
    return { keyVal: sortedByRank[4].val };
  }
  if (r[0] === 0 && r[1] === 1 && r[2] === 2 && r[3] === 11 && r[4] === 12) {
    return { keyVal: sortedByRank[4].val };
  }
  if (r[0] === 0 && r[1] === 1 && r[2] === 2 && r[3] === 3 && r[4] === 12) {
    return { keyVal: sortedByRank[4].val + 4 };
  }
  return null;
}

function evaluateHand(cards) {
  if (!cards || cards.length === 0) return null;
  const sorted = sortCards(cards);
  const len = sorted.length;

  if (len === 1) {
    return {
      type: 'single', count: 1, fiveRank: 0, keyVal: sorted[0].val, cards: sorted,
      displayName: `單張 ${sorted[0].suitSymbol}${sorted[0].label}`
    };
  }
  if (len === 2 && sorted[0].rank === sorted[1].rank) {
    return {
      type: 'pair', count: 2, fiveRank: 0, keyVal: sorted[1].val, cards: sorted,
      displayName: `一對 ${sorted[0].label}`
    };
  }
  if (len === 3 && sorted[0].rank === sorted[1].rank && sorted[1].rank === sorted[2].rank) {
    return {
      type: 'triple', count: 3, fiveRank: 0, keyVal: sorted[2].val, cards: sorted,
      displayName: `三條 ${sorted[0].label}`
    };
  }
  if (len === 5) {
    const isFlush = sorted.every(c => c.suit === sorted[0].suit);
    const straightInfo = evaluateStraight(sorted);
    const counts = new Map();
    for (const c of sorted) counts.set(c.rank, (counts.get(c.rank) || 0) + 1);
    const entries = [...counts.entries()].sort((a, b) => b[1] - a[1] || b[0] - a[0]);

    if (isFlush && straightInfo) {
      return {
        type: 'straightflush', count: 5, fiveRank: FIVE_TYPE_RANK.straightflush,
        keyVal: straightInfo.keyVal, cards: sorted, displayName: '同花順 🔥'
      };
    }
    if (entries[0][1] === 4) {
      const quadRank = entries[0][0];
      return {
        type: 'four', count: 5, fiveRank: FIVE_TYPE_RANK.four,
        keyVal: quadRank * 4 + 3, cards: sorted, displayName: `金剛 (${RANKS[quadRank]}) 💥`
      };
    }
    if (entries[0][1] === 3 && entries[1][1] === 2) {
      const tripRank = entries[0][0];
      return {
        type: 'fullhouse', count: 5, fiveRank: FIVE_TYPE_RANK.fullhouse,
        keyVal: tripRank * 4 + 3, cards: sorted, displayName: `夫佬 (${RANKS[tripRank]})`
      };
    }
    if (isFlush) {
      return {
        type: 'flush', count: 5, fiveRank: FIVE_TYPE_RANK.flush,
        keyVal: sorted[4].val, cards: sorted, displayName: `同花 (${sorted[0].suitSymbol})`
      };
    }
    if (straightInfo) {
      return {
        type: 'straight', count: 5, fiveRank: FIVE_TYPE_RANK.straight,
        keyVal: straightInfo.keyVal, cards: sorted, displayName: '蛇 (順子)'
      };
    }
  }
  return null;
}

function canBeat(candidate, tableHand, mustInclude3D = false) {
  if (!candidate) return false;
  if (mustInclude3D && !candidate.cards.some(c => c.rank === 0 && c.suit === 0)) return false;
  if (!tableHand) return true;
  if (candidate.count !== tableHand.count) return false;
  if (candidate.count === 5 && candidate.fiveRank !== tableHand.fiveRank) {
    return candidate.fiveRank > tableHand.fiveRank;
  }
  return candidate.keyVal > tableHand.keyVal;
}

function generateAllValidHands(handCards, filterCount = null) {
  const sorted = sortCards(handCards);
  const results = [];

  if (!filterCount || filterCount === 1) {
    for (const c of sorted) results.push(evaluateHand([c]));
  }

  const byRank = new Map();
  for (const c of sorted) {
    if (!byRank.has(c.rank)) byRank.set(c.rank, []);
    byRank.get(c.rank).push(c);
  }

  const pairs = [];
  for (const [, g] of byRank) {
    for (let i = 0; i < g.length; i++) {
      for (let j = i + 1; j < g.length; j++) {
        const h = evaluateHand([g[i], g[j]]);
        if (h) pairs.push(h);
      }
    }
  }
  if (!filterCount || filterCount === 2) results.push(...pairs);

  const triples = [];
  for (const [, g] of byRank) {
    for (let i = 0; i < g.length; i++) {
      for (let j = i + 1; j < g.length; j++) {
        for (let k = j + 1; k < g.length; k++) {
          const h = evaluateHand([g[i], g[j], g[k]]);
          if (h) triples.push(h);
        }
      }
    }
  }
  if (!filterCount || filterCount === 3) results.push(...triples);

  if ((!filterCount || filterCount === 5) && sorted.length >= 5) {
    const seen = new Set();
    const addFive = (c5) => {
      const h = evaluateHand(c5);
      if (!h) return;
      const key = h.cards.map(c => c.id).join(',');
      if (!seen.has(key)) { seen.add(key); results.push(h); }
    };

    const patterns = [];
    for (let s = 0; s <= 7; s++) patterns.push([s, s + 1, s + 2, s + 3, s + 4]);
    patterns.push([0, 1, 2, 11, 12], [0, 1, 2, 3, 12]);

    for (const pat of patterns) {
      if (pat.every(r => byRank.has(r))) {
        const [g0, g1, g2, g3, g4] = pat.map(r => byRank.get(r));
        for (let s = 0; s < 4; s++) {
          const sf = pat.map(r => byRank.get(r).find(c => c.suit === s)).filter(Boolean);
          if (sf.length === 5) addFive(sf);
        }
        for (const topCard of g4) addFive([g0[0], g1[0], g2[0], g3[0], topCard]);
      }
    }

    const bySuit = [[], [], [], []];
    for (const c of sorted) bySuit[c.suit].push(c);
    for (let s = 0; s < 4; s++) {
      const g = bySuit[s];
      if (g.length >= 5) {
        for (let top = 4; top < g.length; top++) addFive([g[0], g[1], g[2], g[3], g[top]]);
      }
    }

    for (const t of triples) {
      const tRank = t.cards[0].rank;
      for (const p of pairs) {
        if (p.cards[0].rank !== tRank) { addFive([...t.cards, ...p.cards]); break; }
      }
    }

    for (const [rank, g] of byRank) {
      if (g.length === 4) {
        const kicker = sorted.find(c => c.rank !== rank);
        if (kicker) addFive([...g, kicker]);
      }
    }
  }

  return results.sort((a, b) => {
    if (a.count !== b.count) return a.count - b.count;
    if (a.fiveRank !== b.fiveRank) return a.fiveRank - b.fiveRank;
    return a.keyVal - b.keyVal;
  });
}

function findBeatingHands(handCards, tableHand, mustInclude3D) {
  const filterCount = tableHand ? tableHand.count : null;
  return generateAllValidHands(handCards, filterCount).filter(h => canBeat(h, tableHand, mustInclude3D));
}

function chooseAIMove(room, seatIdx) {
  const hand = (room.hands[seatIdx] || []).map(cardFromVal);
  const tableHand = Array.isArray(room.tableHandVals) && room.tableHandVals.length > 0
    ? evaluateHand(room.tableHandVals.map(cardFromVal))
    : null;
  const options = findBeatingHands(hand, tableHand, room.isFirstTurnOfGame);
  if (options.length === 0) return null;

  const nextCount = (room.hands[(seatIdx + 1) % 4] || []).length;
  if (!tableHand) {
    const fives = options.filter(o => o.count === 5);
    if (fives.length > 0) return fives[0];
    const multi = options.filter(o => o.count === 2 || o.count === 3);
    if (multi.length > 0 && multi[0].cards[0].rank < 10) return multi[0];
    const singles = options.filter(o => o.count === 1);
    if (nextCount === 1 && singles.length > 0) return singles[singles.length - 1];
    return options[0];
  }

  if (tableHand.count === 1 && nextCount === 1) return options[options.length - 1];

  const minOther = Math.min(...room.hands.map((h, i) => (i === seatIdx ? 99 : h.length)));
  const best = options[0];
  if (minOther > 4 && best.count === 1 && best.cards[0].rank === 12 && hand.length > 5 && Math.random() < 0.45) {
    return null;
  }
  return best;
}

function calculateRoundScores(winnerIdx, hands) {
  const deltas = [0, 0, 0, 0];
  let totalWon = 0;
  for (let i = 0; i < 4; i++) {
    if (i === winnerIdx) continue;
    const count = (hands[i] || []).length;
    const mult = count >= 13 ? 4 : count >= 10 ? 3 : count >= 8 ? 2 : 1;
    const loss = count * mult;
    deltas[i] = -loss;
    totalWon += loss;
  }
  deltas[winnerIdx] = totalWon;
  return deltas;
}

function createEmptyBubbles() {
  return [
    { text: '', style: 'neutral' },
    { text: '', style: 'neutral' },
    { text: '', style: 'neutral' },
    { text: '', style: 'neutral' }
  ];
}

function dealNewRound() {
  const deck = shuffleDeck(createDeck());
  const hands = [[], [], [], []];
  let starter = 0;
  for (let i = 0; i < 52; i++) {
    const seat = i % 4;
    const card = deck[i];
    hands[seat].push(card.val);
    if (card.rank === 0 && card.suit === 0) starter = seat;
  }
  for (let i = 0; i < 4; i++) hands[i].sort((a, b) => a - b);
  return {
    hands,
    currentPlayer: starter,
    lastPlayedBy: -1,
    tableHandVals: null,
    isFirstTurnOfGame: true,
    winnerIdx: -1,
    roundDeltas: [0, 0, 0, 0],
    bubbles: createEmptyBubbles()
  };
}

function applyTurnTransition(room, seatIdx, playedHand) {
  let safeMove = playedHand;
  const currentTableHand = Array.isArray(room.tableHandVals) && room.tableHandVals.length > 0
    ? evaluateHand(room.tableHandVals.map(cardFromVal))
    : null;

  if (!safeMove && (!currentTableHand || room.isFirstTurnOfGame)) {
    const handCards = sortCards((room.hands[seatIdx] || []).map(cardFromVal));
    if (handCards.length > 0) {
      const fallback = room.isFirstTurnOfGame
        ? (handCards.find(c => c.rank === 0 && c.suit === 0) || handCards[0])
        : handCards[0];
      safeMove = evaluateHand([fallback]);
    }
  }

  const nextHands = room.hands.map(h => [...h]);
  const nextBubbles = (room.bubbles || createEmptyBubbles()).map(b => ({ ...b }));
  let nextTableHandVals = room.tableHandVals ? [...room.tableHandVals] : null;
  let nextLastPlayedBy = room.lastPlayedBy;
  let nextIsFirst = room.isFirstTurnOfGame;
  let nextStatus = 'playing';
  let nextWinner = -1;
  let nextScores = [...room.scores];
  let nextDeltas = [0, 0, 0, 0];
  const nextPlayer = (seatIdx + 1) % 4;
  let actionType = 'pass';

  if (safeMove) {
    const playedVals = new Set(safeMove.cards.map(c => c.val));
    nextHands[seatIdx] = nextHands[seatIdx].filter(v => !playedVals.has(v));
    nextTableHandVals = safeMove.cards.map(c => c.val);
    nextLastPlayedBy = seatIdx;
    nextIsFirst = false;
    actionType = safeMove.count === 5 ? 'bigplay' : 'play';

    for (let i = 0; i < 4; i++) nextBubbles[i] = { text: '', style: 'neutral' };
    nextBubbles[seatIdx] = { text: safeMove.displayName, style: 'play' };

    if (nextHands[seatIdx].length === 0) {
      nextStatus = 'finished';
      nextWinner = seatIdx;
      nextDeltas = calculateRoundScores(seatIdx, nextHands);
      nextScores = nextScores.map((s, i) => s + nextDeltas[i]);
      actionType = 'win';
    }
  } else {
    nextBubbles[seatIdx] = { text: 'PASS', style: 'pass' };
    if (nextPlayer === nextLastPlayedBy) {
      nextTableHandVals = null;
      for (let i = 0; i < 4; i++) nextBubbles[i] = { text: '', style: 'neutral' };
    }
  }

  const now = Date.now();
  const nextSeat = room.seats[nextPlayer];
  const aiNextAt = nextStatus === 'playing' && nextSeat && nextSeat.isAI
    ? now + Math.max(450, Math.min(2000, room.aiDelayMs || 950))
    : 0;

  return {
    ...room,
    status: nextStatus,
    hands: nextHands,
    scores: nextScores,
    currentPlayer: nextPlayer,
    lastPlayedBy: nextLastPlayedBy,
    tableHandVals: nextTableHandVals,
    isFirstTurnOfGame: nextIsFirst,
    winnerIdx: nextWinner,
    roundDeltas: nextDeltas,
    bubbles: nextBubbles,
    aiNextAt,
    lastAction: { seq: (room.lastAction ? room.lastAction.seq : 0) + 1, type: actionType, by: seatIdx },
    rev: (room.rev || 1) + 1,
    updatedAt: now
  };
}

/* =========================================================
   2. HELPERS & SERIALIZATION
   ========================================================= */
function sanitizeCode(raw) {
  return String(raw || '')
    .replace(/[Ａ-Ｚａ-ｚ０-９]/g, (s) => String.fromCharCode(s.charCodeAt(0) - 0xFEE0))
    .replace(/[^A-Za-z0-9]/g, '')
    .toUpperCase()
    .slice(0, 6);
}

function sanitizeNickname(raw, fallbackId) {
  const cleaned = String(raw || '').trim().slice(0, 12);
  return cleaned || `玩家${String(fallbackId || '000').slice(-3).toUpperCase()}`;
}

function generateRoomCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = '';
  for (let i = 0; i < 6; i++) code += chars[Math.floor(Math.random() * chars.length)];
  return code;
}

function packRoomForPlayer(room, playerId) {
  if (!room) return null;
  const myIdx = playerId ? room.seats.findIndex(s => s && s.uid === playerId) : -1;
  const maskOthers = room.status === 'playing';
  return {
    v: 2,
    c: room.roomCode,
    h: room.hostId,
    st: room.status || 'waiting',
    rd: room.round || 1,
    rv: room.rev || 1,
    ad: room.aiDelayMs || 950,
    cp: typeof room.currentPlayer === 'number' ? room.currentPlayer : 0,
    lp: typeof room.lastPlayedBy === 'number' ? room.lastPlayedBy : -1,
    ft: room.isFirstTurnOfGame ? 1 : 0,
    wi: typeof room.winnerIdx === 'number' ? room.winnerIdx : -1,
    se: (room.seats || []).map((s, i) => [
      (s && s.uid) || '',
      (s && s.name) || DEFAULT_AI_NAMES[i],
      (s && s.avatar) || DEFAULT_AI_AVATARS[i],
      (s && !s.isAI && s.uid) ? 0 : 1
    ]),
    sc: room.scores || [0, 0, 0, 0],
    hd: (room.hands || [[], [], [], []]).map((h, i) => {
      if (maskOthers && i !== myIdx) return new Array((h || []).length).fill(0);
      return h || [];
    }),
    bu: (room.bubbles || createEmptyBubbles()).map(b => [
      (b && b.text) || '',
      b && b.style === 'pass' ? 2 : b && b.style === 'play' ? 1 : 0
    ]),
    th: Array.isArray(room.tableHandVals) && room.tableHandVals.length > 0 ? room.tableHandVals : null,
    dl: room.roundDeltas || [0, 0, 0, 0],
    la: room.lastAction || { seq: 0, type: 'created' },
    ct: room.createdAt || Date.now(),
    ts: room.updatedAt || Date.now()
  };
}

function jsonResponse(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store, no-cache, must-revalidate, max-age=0'
    }
  });
}

/* =========================================================
   3. NETLIFY BLOBS STORAGE WITH OPTIMISTIC LOCKING
   ========================================================= */
function getRoomStore() {
  return getStore({ name: STORE_NAME, consistency: 'strong' });
}

const roomKey = (code) => `room:${code}`;

async function updateLobbyIndex(store, code, room) {
  const now = Date.now();
  for (let attempt = 0; attempt < 4; attempt++) {
    const entry = await store.getWithMetadata(LOBBY_KEY, { type: 'json' });
    const index = (entry && entry.data && typeof entry.data === 'object') ? { ...entry.data } : {};

    // Prune expired rooms
    for (const [k, v] of Object.entries(index)) {
      if (!v || now - (v.updatedAt || 0) > ROOM_TTL_MS) delete index[k];
    }

    if (!room || room.status === 'closed') {
      delete index[code];
    } else {
      const seats = room.seats || [];
      const humanCount = seats.filter(s => s && !s.isAI && s.uid).length;
      if (humanCount <= 0) {
        delete index[code];
      } else {
        index[code] = {
          roomCode: room.roomCode,
          hostName: (seats.find(s => s && s.uid === room.hostId)?.name) || '房主',
          status: room.status || 'waiting',
          humanCount,
          updatedAt: room.updatedAt || now
        };
      }
    }

    const opts = entry && entry.etag ? { onlyIfMatch: entry.etag } : { onlyIfNew: true };
    const res = await store.setJSON(LOBBY_KEY, index, opts);
    if (!res || res.modified) return;
  }
}

async function mutateRoom(store, code, mutator) {
  const key = roomKey(code);
  for (let attempt = 0; attempt < 6; attempt++) {
    const entry = await store.getWithMetadata(key, { type: 'json' });
    if (!entry || !entry.data) {
      return { ok: false, notFound: true, error: `找不到房號 ${code}，請確認房號正確且房主仍在房間內` };
    }
    const room = entry.data;
    const outcome = mutator(room);
    if (!outcome || !outcome.ok) return outcome || { ok: false, error: '操作無效' };
    if (outcome.noWrite) return outcome;

    const saveRes = await store.setJSON(key, outcome.room, { onlyIfMatch: entry.etag });
    if (!saveRes || saveRes.modified) {
      return outcome;
    }
  }
  return { ok: false, conflict: true, error: '房間狀態正在更新，請再試一次' };
}

async function maybeAdvanceAI(store, code, room) {
  if (!room || room.status !== 'playing') return room;
  const curSeat = room.seats && room.seats[room.currentPlayer];
  if (!curSeat || !curSeat.isAI) return room;
  if (Date.now() < (room.aiNextAt || 0)) return room;

  const res = await mutateRoom(store, code, (latest) => {
    if (!latest || latest.status !== 'playing') return { ok: true, room: latest, noWrite: true };
    const seat = latest.seats && latest.seats[latest.currentPlayer];
    if (!seat || !seat.isAI || Date.now() < (latest.aiNextAt || 0)) {
      return { ok: true, room: latest, noWrite: true };
    }
    const move = chooseAIMove(latest, latest.currentPlayer);
    const nextRoom = applyTurnTransition(latest, latest.currentPlayer, move);
    return { ok: true, room: nextRoom };
  });

  if (res && res.ok && res.room) return res.room;
  const refreshed = await store.getWithMetadata(roomKey(code), { type: 'json' });
  return refreshed ? refreshed.data : room;
}

/* =========================================================
   4. HTTP REQUEST HANDLER
   ========================================================= */
export default async (req) => {
  try {
    const store = getRoomStore();
    const url = new URL(req.url);

    if (req.method === 'GET') {
      const code = sanitizeCode(url.searchParams.get('code'));
      if (!code) {
        // List open rooms
        const entry = await store.getWithMetadata(LOBBY_KEY, { type: 'json' });
        const index = (entry && entry.data && typeof entry.data === 'object') ? entry.data : {};
        const now = Date.now();
        const rooms = Object.values(index)
          .filter(r => r && (now - (r.updatedAt || 0) <= ROOM_TTL_MS) && (r.humanCount || 0) > 0 && (r.status === 'waiting' || (r.status === 'playing' && r.humanCount < 4)))
          .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
        return jsonResponse({ ok: true, rooms, serverTime: now });
      }

      const pid = String(url.searchParams.get('pid') || '');
      const sinceRev = Number(url.searchParams.get('rev') || '0') || 0;

      const entry = await store.getWithMetadata(roomKey(code), { type: 'json' });
      if (!entry || !entry.data) {
        return jsonResponse({ ok: false, notFound: true, error: `找不到房號 ${code}，請確認房號正確且房主仍在房間內` });
      }

      let room = entry.data;
      if (Date.now() - (room.updatedAt || 0) > ROOM_TTL_MS) {
        await store.delete(roomKey(code));
        await updateLobbyIndex(store, code, null);
        return jsonResponse({ ok: false, notFound: true, error: `房號 ${code} 已逾時關閉，請房主重新建立房間` });
      }

      if (room.status === 'playing') {
        room = await maybeAdvanceAI(store, code, room);
      }

      if (sinceRev > 0 && sinceRev === room.rev) {
        return jsonResponse({ ok: true, unchanged: true, rev: room.rev, serverTime: Date.now() });
      }

      return jsonResponse({ ok: true, room: packRoomForPlayer(room, pid), serverTime: Date.now() });
    }

    if (req.method === 'POST') {
      let body = null;
      try {
        const rawText = await req.text();
        body = rawText ? JSON.parse(rawText) : {};
      } catch (e) {
        return jsonResponse({ ok: false, error: '無效的請求格式' }, 400);
      }

      const action = String(body.action || '');
      const playerId = String(body.playerId || '').trim();
      if (!playerId) return jsonResponse({ ok: false, error: '缺少玩家識別碼' }, 400);

      /* ---- CREATE ROOM ---- */
      if (action === 'create') {
        const nickname = sanitizeNickname(body.nickname, playerId);
        const aiDelayMs = Math.max(450, Math.min(2000, Number(body.aiDelayMs) || 950));
        const now = Date.now();

        for (let attempt = 0; attempt < 8; attempt++) {
          const code = generateRoomCode();
          const room = {
            roomCode: code,
            hostId: playerId,
            status: 'waiting',
            round: 1,
            rev: 1,
            aiDelayMs,
            seats: [
              { uid: playerId, name: nickname, avatar: HUMAN_AVATARS[0], isAI: false },
              { uid: null, name: DEFAULT_AI_NAMES[1], avatar: DEFAULT_AI_AVATARS[1], isAI: true },
              { uid: null, name: DEFAULT_AI_NAMES[2], avatar: DEFAULT_AI_AVATARS[2], isAI: true },
              { uid: null, name: DEFAULT_AI_NAMES[3], avatar: DEFAULT_AI_AVATARS[3], isAI: true }
            ],
            scores: [0, 0, 0, 0],
            hands: [[], [], [], []],
            bubbles: createEmptyBubbles(),
            tableHandVals: null,
            currentPlayer: 0,
            lastPlayedBy: -1,
            isFirstTurnOfGame: true,
            winnerIdx: -1,
            roundDeltas: [0, 0, 0, 0],
            aiNextAt: 0,
            processedMoveIds: [],
            lastAction: { seq: 0, type: 'created' },
            createdAt: now,
            updatedAt: now
          };

          const res = await store.setJSON(roomKey(code), room, { onlyIfNew: true });
          if (!res || res.modified) {
            await updateLobbyIndex(store, code, room);
            return jsonResponse({ ok: true, roomCode: code, seatIndex: 0, room: packRoomForPlayer(room, playerId) });
          }
        }
        return jsonResponse({ ok: false, error: '建立房間忙碌，請稍後再試' }, 500);
      }

      const code = sanitizeCode(body.code);
      if (code.length !== 6) {
        return jsonResponse({ ok: false, error: '請輸入完整的 6 碼英文數字房號！' }, 400);
      }

      /* ---- JOIN ROOM ---- */
      if (action === 'join') {
        const nickname = sanitizeNickname(body.nickname, playerId);
        const res = await mutateRoom(store, code, (room) => {
          if (room.status === 'closed') {
            return { ok: false, closed: true, error: `房號 ${code} 已關閉，請房主重新開房` };
          }
          if (Date.now() - (room.updatedAt || 0) > ROOM_TTL_MS) {
            return { ok: false, notFound: true, error: `房號 ${code} 已逾時關閉，請房主重新開房` };
          }

          const seats = room.seats.map(s => ({ ...s }));
          let seatIdx = seats.findIndex(s => s && s.uid === playerId);
          if (seatIdx !== -1) {
            seats[seatIdx].name = nickname;
            const nextRoom = { ...room, seats, rev: (room.rev || 1) + 1, updatedAt: Date.now() };
            return { ok: true, seatIndex: seatIdx, room: nextRoom };
          }

          seatIdx = seats.findIndex(s => !s || s.isAI || !s.uid);
          if (seatIdx === -1) {
            return { ok: false, error: '房間已滿 (4/4 真人)' };
          }

          seats[seatIdx] = {
            uid: playerId,
            name: nickname,
            avatar: HUMAN_AVATARS[seatIdx % HUMAN_AVATARS.length],
            isAI: false
          };

          const nextRoom = {
            ...room,
            seats,
            aiNextAt: (room.status === 'playing' && room.currentPlayer === seatIdx) ? 0 : room.aiNextAt,
            rev: (room.rev || 1) + 1,
            updatedAt: Date.now()
          };
          return { ok: true, seatIndex: seatIdx, room: nextRoom };
        });

        if (!res.ok) return jsonResponse(res);
        await updateLobbyIndex(store, code, res.room);
        return jsonResponse({ ok: true, seatIndex: res.seatIndex, room: packRoomForPlayer(res.room, playerId) });
      }

      /* ---- START / NEXT ROUND ---- */
      if (action === 'start') {
        const isNextRound = Boolean(body.isNextRound);
        const aiDelayMs = body.aiDelayMs ? Math.max(450, Math.min(2000, Number(body.aiDelayMs))) : null;

        const res = await mutateRoom(store, code, (room) => {
          if (room.status === 'closed') return { ok: false, error: '房間已關閉' };
          if (room.hostId !== playerId) return { ok: false, error: '只有房主可以開始對局' };

          const dealt = dealNewRound();
          const nextRound = isNextRound ? (room.round || 1) + 1 : 1;
          const nextScores = isNextRound ? [...room.scores] : [0, 0, 0, 0];
          const delay = aiDelayMs || room.aiDelayMs || 950;
          const now = Date.now();
          const starterSeat = room.seats[dealt.currentPlayer];

          const nextRoom = {
            ...room,
            status: 'playing',
            round: nextRound,
            aiDelayMs: delay,
            scores: nextScores,
            hands: dealt.hands,
            bubbles: dealt.bubbles,
            tableHandVals: null,
            currentPlayer: dealt.currentPlayer,
            lastPlayedBy: -1,
            isFirstTurnOfGame: true,
            winnerIdx: -1,
            roundDeltas: [0, 0, 0, 0],
            aiNextAt: starterSeat && starterSeat.isAI ? now + delay : 0,
            processedMoveIds: [],
            lastAction: { seq: (room.lastAction ? room.lastAction.seq : 0) + 1, type: 'play', by: -1 },
            rev: (room.rev || 1) + 1,
            updatedAt: now
          };
          return { ok: true, room: nextRoom };
        });

        if (!res.ok) return jsonResponse(res);
        await updateLobbyIndex(store, code, res.room);
        return jsonResponse({ ok: true, room: packRoomForPlayer(res.room, playerId) });
      }

      /* ---- PLAY OR PASS MOVE ---- */
      if (action === 'move') {
        const moveId = String(body.moveId || '');
        const cardVals = Array.isArray(body.cards) ? body.cards.map(Number) : null;

        const res = await mutateRoom(store, code, (room) => {
          if (room.status !== 'playing') {
            return { ok: true, room, noWrite: true };
          }
          if (moveId && Array.isArray(room.processedMoveIds) && room.processedMoveIds.includes(moveId)) {
            return { ok: true, room, noWrite: true };
          }

          const seatIdx = room.currentPlayer;
          const seatObj = room.seats[seatIdx];
          if (!seatObj || seatObj.isAI || seatObj.uid !== playerId) {
            return { ok: false, error: '目前未輪到你出牌', room };
          }

          const currentTableHand = Array.isArray(room.tableHandVals) && room.tableHandVals.length > 0
            ? evaluateHand(room.tableHandVals.map(cardFromVal))
            : null;

          let playedHand = null;
          if (cardVals && cardVals.length > 0) {
            const handSet = new Set(room.hands[seatIdx] || []);
            const uniqueVals = [...new Set(cardVals)];
            if (uniqueVals.length !== cardVals.length || uniqueVals.some(v => !handSet.has(v))) {
              return { ok: false, error: '手牌狀態已更新，請重新選擇', room };
            }
            playedHand = evaluateHand(uniqueVals.map(cardFromVal));
            if (!canBeat(playedHand, currentTableHand, room.isFirstTurnOfGame)) {
              return { ok: false, error: '所選牌型無法打出！', room };
            }
          } else {
            if (!currentTableHand || room.isFirstTurnOfGame) {
              return { ok: false, error: '目前為自由出牌，不能 PASS！', room };
            }
          }

          const nextRoom = applyTurnTransition(room, seatIdx, playedHand);
          if (moveId) {
            const ids = Array.isArray(room.processedMoveIds) ? [...room.processedMoveIds, moveId] : [moveId];
            nextRoom.processedMoveIds = ids.slice(-30);
          }
          return { ok: true, room: nextRoom };
        });

        if (!res.ok) {
          return jsonResponse({
            ok: false,
            error: res.error,
            room: res.room ? packRoomForPlayer(res.room, playerId) : undefined
          });
        }
        return jsonResponse({ ok: true, room: packRoomForPlayer(res.room, playerId) });
      }

      /* ---- LEAVE ROOM ---- */
      if (action === 'leave') {
        const res = await mutateRoom(store, code, (room) => {
          if (room.status === 'closed') return { ok: true, room, noWrite: true };

          if (room.hostId === playerId) {
            const closedRoom = {
              ...room,
              status: 'closed',
              aiNextAt: 0,
              rev: (room.rev || 1) + 1,
              updatedAt: Date.now()
            };
            return { ok: true, room: closedRoom };
          }

          const idx = room.seats.findIndex(s => s && s.uid === playerId);
          if (idx === -1) return { ok: true, room, noWrite: true };

          const seats = room.seats.map(s => ({ ...s }));
          seats[idx] = {
            uid: null,
            name: DEFAULT_AI_NAMES[idx],
            avatar: DEFAULT_AI_AVATARS[idx],
            isAI: true
          };

          const now = Date.now();
          const nextRoom = {
            ...room,
            seats,
            aiNextAt: (room.status === 'playing' && room.currentPlayer === idx)
              ? now + (room.aiDelayMs || 950)
              : room.aiNextAt,
            rev: (room.rev || 1) + 1,
            updatedAt: now
          };
          return { ok: true, room: nextRoom };
        });

        if (res && res.ok && res.room) {
          await updateLobbyIndex(store, code, res.room.status === 'closed' ? null : res.room);
        }
        return jsonResponse({ ok: true });
      }

      return jsonResponse({ ok: false, error: '不支援的操作' }, 400);
    }

    return jsonResponse({ ok: false, error: 'Method not allowed' }, 405);
  } catch (err) {
    console.error('Big2 rooms API error:', err);
    return jsonResponse({ ok: false, error: '伺服器暫時繁忙，請稍後再試' }, 500);
  }
};

export const config = {
  path: '/api/rooms'
};
