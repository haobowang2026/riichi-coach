"""Encode one four-player hand from the player's own tiles and public moves."""
import json
from review import TILES, libriichi, np, ort, ROOT
from record import tile

def read_model():
    opts = ort.SessionOptions()
    opts.intra_op_num_threads = 2
    opts.inter_op_num_threads = 1
    return ort.InferenceSession(str(ROOT / 'model.onnx'), opts, providers=['CPUExecutionProvider'])

def call_parts(m):
    targets = [i for i, seat in enumerate(m['from']) if seat != m['seat']]
    if len(targets) != 1 or len(m['tiles']) != len(m['from']):
        raise ValueError('副露来源不明确')
    i = targets[0]
    return m['from'][i], tile(m['tiles'][i]), [tile(t) for j,t in enumerate(m['tiles']) if j != i]

def visible_steps(rd, me):
    events = rd['events']
    if me not in range(4) or not events or events[0]['move']['type'] != 'start':
        raise ValueError('没有本座的开局记录')
    if any(b['step'] != a['step'] + 1 for a,b in zip(events, events[1:])):
        raise ValueError('小局存在缺步')
    player = libriichi.state.PlayerState(me)
    def send(kind, **kw):
        return player.update(json.dumps(dict(type=kind, **kw)))
    send('start_game', names=['']*4, kyoku_first=0, aka_flag=True)
    markers, pons, pending = [], {}, None
    for row in events:
        m = row['move']
        typ, seat = m['type'], m.get('seat')
        if typ in ('win','draw_end'):
            break
        if pending is not None:
            send('reach_accepted',actor=pending)
            pending = None
        current = row.get('markers', [])
        if typ != 'start':
            for t in current[len(markers):]:
                send('dora',dora_marker=tile(t))
        markers = current
        if typ == 'start':
            hand = list(map(tile,m['hand']))
            dealer = rd['dealer']
            if len(hand) != (14 if dealer==me else 13) or not markers:
                raise ValueError('初始手牌或宝牌不全')
            draw = hand.pop() if dealer == me else '?'
            hands = [['?']*13 for _ in range(4)]
            hands[me] = hand
            send('start_kyoku',bakaze='ESWN'[rd['wind']],kyoku=dealer+1,honba=rd['honba'],
                 oya=dealer,kyotaku=m['sticks'],scores=m['scores'],dora_marker=tile(markers[0]),tehais=hands)
            candidate=send('tsumo',actor=dealer,pai=draw)
        elif typ == 'draw':
            candidate=send('tsumo',actor=seat,pai=tile(m['tile']) if seat==me else '?')
        elif typ == 'discard':
            if m['reach']:
                send('reach',actor=seat)
                pending=seat
            candidate=send('dahai',actor=seat,pai=tile(m['tile']),tsumogiri=m['drawn'])
        elif typ in ('chi','pon','daiminkan'):
            target,taken,used=call_parts(m)
            candidate=send(typ,actor=seat,target=target,pai=taken,consumed=used)
            if typ=='pon':
                pons[seat,taken.rstrip('r')]=[taken,*used]
        elif typ=='ankan':
            used=list(map(tile,m['tiles']))
            if len(used)!=4: raise ValueError('暗杠记录不全')
            candidate=send('ankan',actor=seat,consumed=used)
        elif typ=='kakan':
            t=tile(m['tile'])
            candidate=send('kakan',actor=seat,pai=t,consumed=pons[seat,t.rstrip('r')])
        else:
            raise ValueError('此玩法暂不适用 S42')
        yield row, candidate, player

def ranked_actions(player, net, select_kan=False):
    obs, mask = player.encode_obs(4, select_kan)
    obs = np.asarray(obs, np.float32)
    mask = np.asarray(mask, bool)
    legal = np.flatnonzero(mask)
    if not len(legal):
        return []
    if len(legal) == 1:
        return [int(legal[0])]
    q = net.run(None, {'obs':obs[None], 'mask':mask[None]})[0][0]
    if not np.isfinite(q[legal]).all():
        raise ValueError('模型合法动作分数异常')
    return [int(i) for i in legal[np.argsort(-q[legal],kind='stable')]]

def same_hand(player, hand):
    counts = [0]*34
    reds = [False]*3
    for t in hand:
        idx = TILES.index(tile(t))
        if idx >= 34:
            suit = idx-34
            if reds[suit]:
                return False
            reds[suit] = True
            idx = suit*9+4
        counts[idx] += 1
    return counts == list(player.tehai) and reds == list(player.akas_in_hand)
