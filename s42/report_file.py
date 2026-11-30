"""Open the desktop's own finished archive or a complete imported four-player replay."""
from pathlib import Path
from html import escape
import json
import sys
import re
from record import tile as tile_code
from review import review, tile as tile_name
from review_inbox import report, event_rule
from visible_state import read_model

EFFORT = {'none':'关闭','minimal':'极低','low':'低','medium':'中','high':'高','xhigh':'超高','max':'最大','ultra':'极致'}


def cell(value):
    return '<td>' + escape(str(value)) + '</td>'


def action_name(action):
    if not isinstance(action,str) or not action.strip():
        return str(action or '')
    verb,*parts = action.split()
    names = {'discard':'打','riichi':'立直打','chi':'吃','pon':'碰','ankan':'暗杠','kakan':'加杠','daiminkan':'明杠',
             'pass':'跳过','kita':'拔北','ron':'荣和','tsumo':'自摸','exchange':'换出','give':'返还','take':'取','gap':'定缺',
             'lock':'锁定','unveil':'揭牌'}
    result = names.get(verb,verb)
    previous_tile = False
    for token in parts:
        is_tile = re.fullmatch(r'(?:[0-9][mps]|[1-7]z)',token) is not None
        if is_tile:
            result += ('、' if previous_tile else '') + tile_name(tile_code(token))
        else:
            tags = {'then':'，随后打','held':'（手切旧牌）','hidden':'（暗打）','s':'条','p':'筒','m':'万'}
            result += tags.get(token,'（'+token[3:]+'点）' if token.startswith('bet') and token[3:].isdigit() else ' '+token)
        previous_tile = is_tile
    return result


def table(headings, rows):
    if not rows:
        return '<p>没有可比较的记录。</p>'
    header = ''.join('<th>' + escape(h) + '</th>' for h in headings)
    body = ''.join('<tr>' + ''.join(cell(c) for c in row) + '</tr>' for row in rows)
    return '<div class="scroll"><table><thead><tr>' + header + '</tr></thead><tbody>' + body + '</tbody></table></div>'


def render_archive(doc, dest):
    net = read_model() if doc['players'] == 4 and any(not event_rule(r) for r in doc['rounds']) else None
    result = report(doc, net)
    seen = []
    for rd in doc['rounds']:
        label = '东南西北'[rd['wind']] + str(rd['dealer'] + 1) + '局 ' + str(rd['honba']) + '本场'
        for e in rd['events']:
            d = e.get('decision') or {}
            sig = (d.get('display') or {}).get('last') or {}
            if sig.get('action'):
                engine = sig.get('reportedModel') or {'s42':'本机 S42','v1':'V1','rules':'本机规则','cloud':'云端'}.get(sig.get('source'),'')
                if sig.get('source')=='s42':
                    reason={'protect_lead':'保首位','clear_discard':'牌效一致'}.get(sig.get('reason'))
                    if reason: engine += ' · '+reason
                    alternative=sig.get('cloudReview')
                    if isinstance(alternative, dict) and isinstance(alternative.get('action'), str):
                        name = alternative.get('reportedModel') or '云端'
                        engine += '（' + str(name) + ' 提议' + action_name(alternative['action']) + '）'
                prior = sig.get('prior')
                if sig.get('source')=='cloud' and sig.get('reason')=='ahead_plan':
                    engine += ' · 回合前定牌'
                    if not sig.get('reportedEffort') and isinstance(prior,dict) and prior.get('effort') in EFFORT:
                        engine += '（'+EFFORT[prior['effort']]+'档）'
                elif isinstance(prior,dict) and isinstance(prior.get('action'),str):
                    origin = str(prior.get('model') or '本机')
                    if prior.get('effort') in EFFORT: origin += ' '+EFFORT[prior['effort']]+'档'
                    plan_label = '方案' if prior.get('covered') else '方向下的本机预案' if prior.get('model') else '预案'
                    engine += '（回合前' + origin + plan_label + ' ' + action_name(prior['action']) + '）'
                if sig.get('source')=='cloud':
                    requested,served=sig.get('requestedEffort'),sig.get('reportedEffort')
                    if served in EFFORT: engine += ' · 回执'+EFFORT[served]+'档'
                    if requested in EFFORT and requested!=served: engine += ' · 请求'+EFFORT[requested]+'档'
                seen.append((label, d.get('turn',''), action_name(sig['action']), engine, sig.get('elapsedMs','')))
    diffs = [(r['round'],r['turn'],r['actual'],r['best']) for r in result['disagreements']]
    place = '第 '+str(result['place'])+' 名' if result['place'] else '顺位未记录'
    notes = ''.join('<li>第 '+str(r['round'])+' 小局 · '+escape(r['reason'])+'</li>' for r in result['omitted'])
    page = '<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">'
    page += '<title>雀魂赛后复盘</title><style>body{max-width:960px;margin:32px auto;padding:0 16px;background:#fafafa;color:#19332f;font:15px/1.65 system-ui,sans-serif}h1{font-size:25px}h2{font-size:19px}.scroll{overflow:auto}th,td{padding:6px 12px;text-align:left;border-bottom:1px solid #d4dedb}table{width:100%;border-collapse:collapse;background:white}</style>'
    page += '<h1>雀魂赛后复盘</h1><p>'+place+' · '+str(result['hands'])+' 小局 · '+str(len(seen))+' 条当巡建议</p>'
    page += '<h2>S42 与实际选择不同的决定</h2>'+table(['场面','巡目','实际选择','S42 首选'],diffs)
    if notes: page += '<ul>'+notes+'</ul>'
    page += '<h2>当时显示的提示</h2>'+table(['场面','巡目','建议','来源','耗时（毫秒）'],seen)
    dest.write_text(page,encoding='utf8')


def main():
    src, dest, seat = sys.argv[1:]
    src, dest = Path(src), Path(dest)
    try:
        doc=json.loads(src.read_text(encoding='utf-8-sig'))
    except json.JSONDecodeError:
        doc=None  # An MJAI file contains one JSON value per line.
    if isinstance(doc,dict) and doc.get('format')=='riichi-coach-game-v1':
        render_archive(doc,dest)
    else:
        if seat not in ('0','1','2','3'):
            raise ValueError('完整牌谱需要选择起始座位。')
        review(src,int(seat),dest)


if __name__=='__main__':
    try: main()
    except (ValueError,OSError,KeyError,RuntimeError,IndexError) as err:
        print(str(err),file=sys.stderr);sys.exit(1)
