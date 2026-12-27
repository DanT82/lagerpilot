"""Datenbanktests gegen eine lokale PostgreSQL. Start: siehe README.md"""
import json, subprocess, sys, uuid
PSQL = sys.argv[1:]
U = {n: f'00000000-0000-0000-0000-00000000000{i}' for i, n in enumerate(['daniel', 'philipp', 'fremd', 'lesen', 'unbest'], 1)}
def q(user, sql, ok=True):
    role = 'anon' if user is None else 'authenticated'
    s = f"set role {role}; set request.uid='{U.get(user, '')}'; {sql}"
    r = subprocess.run([*PSQL, '-qAt', '-v', 'ON_ERROR_STOP=1', '-c', s], capture_output=True, text=True)
    if ok: assert r.returncode == 0, r.stderr
    return r.stdout.strip() if r.returncode == 0 else 'ERR ' + r.stderr.strip()
esc = lambda o: json.dumps(o, ensure_ascii=False).replace("'", "''")
def op(user, m, ok=True, id=None, **k):
    o = dict(id=id or str(uuid.uuid4()), at='2027-01-08T09:42:00Z', by='x', **k)
    if o['kind'] in ('run_start', 'book', 'run_finish'): o['at'] = subprocess.run([*PSQL, '-qAt', '-c', 'select clock_timestamp()'], capture_output=True, text=True).stdout.strip()
    return q(user, f"select public.apply_op('{m}', '{esc(o)}')", ok)
snap = lambda u, m: json.loads(q(u, f"select public.get_snapshot('{m}')"))
n = 0
def check(name, cond, info=''):
    global n; n += 1
    print(('ok   ' if cond else 'FEHLER ') + name, '' if cond else info)
    if not cond: sys.exit(1)

m = q('daniel', "select public.create_market('EDEKA Test','Daniel')")
m2 = q('fremd', "select public.create_market('Anderer Markt','Fremd')")
q('daniel', f"insert into public.invites values ('{m}','Philipp@test.de','Philipp','deputy'),('{m}','lesen@test.de','Leser','viewer'),('{m}','unbestaetigt@test.de','X','admin')")
check('Einladung einlösen', q('philipp', 'select public.accept_invites()') == '1' and q('lesen', 'select public.accept_invites()') == '1')
check('Unbestätigte E-Mail wird abgewiesen', q('unbest', 'select public.accept_invites()') == '0')
art = lambda i, name, per, v=0, g='Saft': dict(id=i, brand='Albi', name=name, size=1, unit='l', unitsPerPack=per, group=g, aliases=['Albi ' + name[:3]], active=True, version=v, ean='0012345')
op('daniel', m, kind='articles', rows=[art('o', 'Orange', 6), art('b', 'Banane', 6)])
ro = lambda i, num: dict(id=i, number=num, label='', group='Saft', location='', kind='regular', notes='', status='open')
op('daniel', m, kind='rolli', row=ro('r1', 1), expected=0); op('philipp', m, kind='rolli', row=ro('r7', 7), expected=0)
s = snap('philipp', m)
check('EAN behält führende Nullen', s['articles']['o']['ean'] == '0012345' and s['articles']['o']['aliases'] == ['Albi Ora'])
book = lambda u, r, mode, lines, exp, ok=True, id=None, open=[]: op(u, m, ok, id, kind='book', rolliId=r, mode=mode, lines=lines, transcript='t', durationSec=61.4, open=open, expected=exp)
items = lambda r: snap('daniel', m)['rollis'][r]['items']
book('daniel', 'r1', 'full', {'o': 7}, 1); book('daniel', 'r1', 'add', {'o': 3}, None)
check('1/9: 7 + 3 = 10', items('r1') == {'o': 10})
book('philipp', 'r1', 'correct', {'o': 6}, 3)
check('5: Korrektur auf 6', items('r1') == {'o': 6})
same = str(uuid.uuid4())
a = book('daniel', 'r1', 'add', {'o': 5}, None, id=same); b = book('daniel', 'r1', 'add', {'o': 5}, None, id=same)
check('15/10: doppelt zugestellt, einmal gebucht', (a, b) == ('ok', 'duplicate') and items('r1') == {'o': 11})
e = book('philipp', 'r1', 'full', {'b': 1}, 2, ok=False)
check('11: Konflikt erkannt', 'LP_CONFLICT' in e and items('r1') == {'o': 11}, e)
e = book('philipp', 'r1', 'full', {'b': 1}, 2, ok=False, id=same + 'x'); e2 = book('philipp', 'r1', 'full', {'b': 1}, None, id=same + 'x')
check('Nach Konflikt mit derselben ID erneut sendbar', e2 == 'ok' and items('r1') == {'b': 1}, e2)
check('8: Historie bleibt', len([x for x in snap('daniel', m)['recordings'] if x['rolliId'] == 'r1']) == 5)
book('daniel', 'r7', 'full', {'o': 12}, 1)
op('daniel', m, kind='move', fromId='r7', toId='r1', articleId='o', qty=4)
check('14: Verschieben', items('r7') == {'o': 8} and items('r1') == {'b': 1, 'o': 4})
check('Zu viel verschieben scheitert', 'LP_CONFLICT' in op('daniel', m, False, kind='move', fromId='r7', toId='r1', articleId='o', qty=99))
check('Negative Menge scheitert', 'LP_INVALID' in book('daniel', 'r1', 'add', {'o': -3}, None, ok=False))
check('Unbekannter Artikel scheitert', book('daniel', 'r1', 'add', {'xx': 3}, None, ok=False).startswith('ERR'))
# Zähldurchgang
op('daniel', m, kind='run_start', run=dict(id='run1', scope='Saft'))
check('Unvollständiger Durchgang nicht abschließbar', 'LP_INVALID' in op('daniel', m, False, kind='run_finish', runId='run1'))
v = snap('daniel', m)['rollis']
book('daniel', 'r1', 'full', {'o': 5}, v['r1']['version'], open=[dict(id='op1', mode='full', raw='acht Albi Apfel', qty=8, packs=False, candidates=['b'])])
book('daniel', 'r7', 'full', {'o': 12, 'b': 2}, v['r7']['version'])
check('Offene Position blockiert Abschluss', 'LP_INVALID' in op('daniel', m, False, kind='run_finish', runId='run1'))
op('philipp', m, kind='open_resolve', openId='op1', articleId='b', qty=8)
check('Geklärte Position gebucht', items('r1') == {'o': 5, 'b': 8})
op('daniel', m, kind='run_finish', runId='run1')
sn = snap('daniel', m)['runs']['run1']['snapshot']
check('4: 5 + 12 = 17 im Durchgang', sn == dict(rollis=2, units=27, articles=2, byArticle=dict(o=17, b=10), byGroup=dict(Saft=27)), sn)
# Bestandskontrolle
ln = dict(articleId='o', stock=42, shelf=None, extra=None, system=None, done=False)
op('daniel', m, kind='check_start', checkId='c1', title='T', lines=[ln])
check('12: Ungezähltes Regal bleibt leer', snap('daniel', m)['checks']['c1']['lines']['o']['shelf'] is None)
op('philipp', m, kind='check_line', checkId='c1', line={**ln, 'shelf': 13})
check('3: Regalwert gespeichert', snap('daniel', m)['checks']['c1']['lines']['o']['shelf'] == 13)
op('daniel', m, kind='rolli_delete', rolliId='r1', deleted=True)
s = snap('daniel', m)
check('13: Historie nach Löschen vorhanden', s['rollis']['r1']['deletedAt'] and any(x['rolliId'] == 'r1' for x in s['recordings']))
# Artikel löschen
op('daniel', m, kind='articles', rows=[art('w1', 'Weg eins', 6), art('w2', 'Weg zwei', 6)])
check('Leser darf nicht löschen', 'LP_DENIED' in op('lesen', m, False, kind='articles_delete', ids=['w1']))
op('fremd', m2, kind='articles_delete', ids=['w1', 'o'])
check('Fremder Markt löscht nichts bei uns', 'w1' in snap('daniel', m)['articles'])
op('philipp', m, kind='articles_delete', ids=['w1', 'w2', 'o'])
s = snap('daniel', m)
check('Unbenutzte Artikel gelöscht, benutzte nur ausgeblendet', 'w1' not in s['articles'] and 'w2' not in s['articles'] and s['articles']['o']['active'] is False and s['rollis']['r7']['items']['o'] == 12)
op('daniel', m, kind='articles', rows=[art('w1', 'Weg eins', 6, 1)])
check('Rückgängig nach dem Löschen', 'w1' in snap('daniel', m)['articles'])
# Rechte
check('Leser darf lesen, nicht schreiben', snap('lesen', m)['articles'] and 'LP_DENIED' in op('lesen', m, False, kind='rolli_delete', rolliId='r7', deleted=True))
check('Stellvertretung darf Einstellungen nicht ändern', 'LP_DENIED' in op('philipp', m, False, kind='settings', settings={}))
f = snap('fremd', m)
check('Fremder Markt sieht nichts', f['articles'] == {} and f['rollis'] == {} and f['recordings'] == [] and f['settings'] is None)
check('Fremder Markt schreibt nichts', 'LP_DENIED' in op('fremd', m, False, kind='rolli_delete', rolliId='r7', deleted=True))
for t in ['articles', 'rollis', 'rolli_items', 'recordings', 'open_positions', 'count_runs', 'stock_checks', 'stock_check_lines', 'applied_ops', 'members', 'markets', 'invites']:
    c = 'id' if t == 'markets' else 'market_id'
    assert q('fremd', f"select count(*) from public.{t} where {c}='{m}'") == '0', t
    assert q(None, f"select count(*) from public.{t}", False).startswith('ERR'), t
check('Alle Tabellen für Fremde leer und ohne Anmeldung gesperrt', True)
check('Direktes Schreiben an apply_op vorbei gesperrt', q('daniel', f"delete from public.recordings", False).startswith('ERR') and q('daniel', "select public.lp_book(gen_random_uuid(),'','add','{}')", False).startswith('ERR'))
check('Niemand kann sich selbst hochstufen', q('philipp', f"update public.members set role='admin' where user_id='{U['philipp']}' returning role", True) == '' and q('fremd', f"insert into public.members values ('{m}','{U['fremd']}','x','admin')", False).startswith('ERR'))
check('Fremder kann Mitglieder nicht in anderen Markt verschieben', q('fremd', f"update public.members set market_id='{m}'", False).startswith('ERR'))
check('Admin darf Rolle ändern', q('daniel', f"update public.members set role='deputy' where user_id='{U['lesen']}' returning role") == 'deputy')
print(n, 'Datenbanktests bestanden')
