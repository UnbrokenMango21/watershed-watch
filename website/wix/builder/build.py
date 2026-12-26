"""The Watershed Watch website for Wix Studio Two. Every element is a native Wix text, image, button, box or CMS repeater."""
import json, shutil, sys
from lib import *
put = Bundle.put; stk = Bundle.stk
px = lambda n: f'{n}px'
pm = lambda *a, **k: put(*a, unit=px, **k)
sm = lambda *a, **k: {**stk(*a, unit=px, **k), 'max-width': '620px'}
LIME, POOL, SILT, MUTED, OCHRE = 'var(--wst-base-1-color)', 'var(--wst-accent-2-color)', 'var(--wst-shade-1-color)', 'var(--wst-shade-3-color)', 'var(--wst-accent-4-color)'
HAZE = '#C3CFCB'  # quiet text on the pool color
DASH = 'https://watershedwatch.app/dashboard'; WORK = 'https://review.watershedwatch.app/'; LAB = 'https://sites.psu.edu/waqumlab/'
ext = lambda url: {'target': '_blank', 'href': url}
page = lambda slug: {'target': '_self', 'href': slug}
U = lambda x: f'<span style="text-decoration:underline">{x}</span>'
a = lambda url, t: U(f'<a href="{url}" target="_blank" rel="noreferrer noopener">{t}</a>')
al = lambda url, t: U(f'<a href="{url}" target="_self">{t}</a>')
P = lambda *x: ''.join(f'<p>{t}</p>' for t in x)
SHADOW = '0px 18px 44px 0px rgba(7,25,27,0.28)'
PHONE = '900 / 1957'

def svgid(f):
    i = IDS.get(f)
    return f"svgId={{svg(media.getShapeUrl('wix:image://v1/{i}').url, '{i}')}}" if i else f"svgId={{svg('/icons/{f}', '/icons/{f}')}}"
def copy(b, c, head, body, d, m, hs='heading-2', tag='h2', extra=None, on=None, gap=18):
    """A heading, its text and at most one action, in one box."""
    kids = [b.text(c+'-t', f'<{tag}>{head}</{tag}>', hs, stk(n=1, b=gap), sm(n=1, b=14), color=on)]
    if body: kids.append(b.text(c+'-p', body, 'paragraph-1', stk(n=2, b=28 if extra else 0), sm(n=2, b=24 if extra else 0), color=on))
    if extra: kids.append(extra)
    return b.box(c, b.ic(c+'-ic', kids, '1fr', None, (0,0,0,0), (0,0,0,0), section=False, stack=True), d, m)
def cap(p, c, t, d, m, on=None): return p.text(c, f'<p>{t}</p>', 'paragraph-3', d, m, color=on or MUTED)
def phone(p, c, key, d, m, radius=26): return p.image(c, key, d, m, PHONE, frame=True, radius=radius, shadow=SHADOW)

def head(p, title, lead, extra=None):
    """Every inside page opens on the same dark water as Home."""
    kids = [p.text('head-t', f'<h1>{title}</h1>', 'heading-1', put('86%', row=1, b=26), {**pm(row=1, b=18)}, color=LIME),
            p.text('head-p', lead, 'paragraph-1', put('52%', row=2, b=30 if extra else 0), {**pm(row=2, b=26 if extra else 0), 'max-width':'620px'}, color=HAZE)]
    if extra: kids.append(extra)
    p.section('head', p.ic('head-ic', kids, 'min-content min-content 1fr' if extra else 'min-content 1fr', p.bg('head-bg', POOL), (56,72,72,72), (36,24,48,24)))

def home():
    p = Page('(home)', 'c1dmp', 'Home', ('Watershed Watch | Stream research at Penn State', 'A Penn State lab samples Pennsylvania streams, tests the water and publishes the reviewed readings.'))
    # 1. Out in the stream. The headline sits above the photograph, so nothing covers it.
    btn = p.button('open-b', 'See the readings', ext(DASH), put('max-content', row=1, h='end', v='end', b=6), pm('max-content', row=3, t=22), 'secondary')
    kids = [p.text('open-t', '<h1>Out in Pennsylvania’s streams</h1>', 'heading-1', put('100%', row=1), pm(row=1, b=18), color=LIME),
            p.text('open-p', '<p>Watershed Watch is stream research at Penn State. We sample the water, test it and publish what we measure.</p>', 'paragraph-1', put('36%', row=1, v='end', l=462), {**pm(row=2), 'max-width':'620px'}, color=HAZE), btn]
    p.section('open', p.ic('open-ic', kids, '1fr', p.bg('open-bg', POOL), (30,72,44,72), (28,24,34,24), rowsm='min-content min-content 1fr'))
    p.section('photo', p.ic('photo-ic', [p.image('photo-i', 'hero', put(), pm(), '2560 / 1120', '4 / 4.6', priority=True)], '1fr', p.bg('photo-bg', POOL), (0,0,0,0), (0,0,0,0)))
    # 2. Why
    kids = [p.text('why-t', '<h2>Rain picks up whatever is on the land. Soil, fertilizer and road salt wash toward the nearest creek.</h2>', 'heading-2', put('60%', row=1, b=30), pm(row=1, b=18)),
            p.text('why-p', '<p>We want to know how much gets there, what it does to the water, and which fixes help.</p>', 'paragraph-1', put('41%', row=2), {**pm(row=2, b=40), 'max-width':'620px'}),
            p.image('why-i', 'farm', put('31.5%', row=1, span=3, h='end'), pm(row=3), '4 / 4.7', '4 / 3'),
            cap(p, 'why-c', 'Farmland below a wooded ridge.', put('31.5%', row=4, h='end', t=12), pm(row=4, t=10))]
    p.section('why', p.ic('why-ic', kids, 'min-content min-content 1fr min-content', p.bg('why-bg', LIME), (132,72,124,72), (72,24,64,24), rowsm='min-content min-content min-content 1fr'), 'Why')
    # 3. The flow
    inner = p.ic('flow-ic2', [p.text('flow-t', '<h2>How deep, and how fast?</h2>', 'heading-2', {**stk('35%', 1, 16), 'margin-left': '63%'}, sm(n=1, b=12), color=LIME),
        p.text('flow-p', '<p>A tape, a wading rod and two people in the current. Depth and speed give us the flow, and every other reading makes more sense once we know it.</p>', 'paragraph-1', {**stk('34%', 2), 'margin-left': '63%'}, sm(n=2), color=LIME)], '1fr',
        p.bg('flow-shade', 'transparent', gradient='linear-gradient(90deg, rgba(7,25,27,0) 48%, rgba(7,25,27,0.62) 72%, rgba(7,25,27,0.8) 100%)', mgradient='linear-gradient(180deg, rgba(7,25,27,0) 34%, rgba(7,25,27,0.78) 72%, rgba(7,25,27,0.92) 100%)'), (420,72,84,72), (430,24,44,24), section=False, stack=True)
    p.section('flow', p.ic('flow-ic', [p.box('flow-copy', inner, put(v='end'), pm(v='end'))], '1fr', p.bg('flow-photo', '#0A1F1E', 'wading', focal=(50,58)), (0,0,0,0), (0,0,0,0)))
    # 4. The sample and the phone
    kids = [p.image('kit-i', 'bottle', put('62%', row=1, l=-72, b=0), {**pm('114%', row=1, l=-24, b=32)}, '4 / 3', '1 / 1'),
            copy(p, 'kit', 'Fill the bottle, log the visit', P('Temperature, pH and oxygen are measured on the spot. The app keeps the visit on the phone until there’s a signal.'), put('44%', row=2, t=48), pm(row=2, b=36), extra=p.text('kit-l', f'<p>{al("/field-app", "How the field app works")}</p>', 'paragraph-2', stk(n=3), sm(n=3), color='var(--wst-accent-1-color)')),
            phone(p, 'kit-1', 'i_visit', put('20%', row=1, span=2, h='end', r=262, t=112), pm('46%', row=3, h='start')),
            phone(p, 'kit-2', 'i_status', put('20%', row=1, span=2, h='end', t=216), pm('46%', row=3, h='end', t=46)),
            cap(p, 'kit-c', 'iPhone app, with practice records.', put('43%', row=3, h='end', t=20, r=0), pm(row=4, t=16))]
    p.section('kit-s', p.ic('kit-ic', kids, 'min-content min-content 1fr', p.bg('kit-bg', LIME), (124,72,120,72), (0,24,64,24), rowsm='min-content min-content min-content 1fr'))
    # 5. The lab and the second person. The section edge is a stream channel in cross-section.
    p.lay('edge', {**put('112.68%', row=1, l=-72), 'height':'auto', 'aspect-ratio':'1280 / 132'}, {**pm('114.04%', row=1, l=-24), 'height':'auto', 'aspect-ratio':'1280 / 210'}); p.sty('.edge', {'--opacity': 1})
    kids = ['<SvgImage id="edge" className="edge" displayMode={"stretch"} decorative={true} '+svgid('channel.svg')+' />',
        copy(p, 'lab', 'Then to the lab', P('Nitrate, phosphate, sulfate, chloride and sediment take longer. Each result goes back to the visit it came from.'), put('31%', row=2, t=92), pm(row=2, t=52, b=32), on=LIME),
        p.image('lab-i', 'sheet', put('70%', row=2, h='end', r=-110, t=76), pm('160%', row=3), '2488 / 1244', radius=8, shadow=SHADOW),
        p.image('rev-i', 'panel', put('29%', row=3, l=96, t=104), pm('80%', row=5, h='center'), '1260 / 2040', radius=12, shadow=SHADOW),
        copy(p, 'rev', 'Someone else checks it', P('Whoever collected a visit can’t approve it. A second person looks at every number, and sends it back if something seems off.'), put('42%', row=3, h='end', v='center', t=104), pm(row=4, t=72, b=32), on=LIME),
        cap(p, 'lab-c', 'The lab’s spreadsheet and review screen, with practice records.', put('60%', row=4, t=36), pm(row=6, t=20), on=HAZE)]
    p.section('lab-s', p.ic('lab-ic', kids, 'min-content min-content min-content 1fr', p.bg('lab-bg', POOL), (0,72,96,72), (0,24,56,24), rowsm='min-content '*5+'1fr'))
    # 6. The public dashboard
    btn = p.button('pub-b', 'Open the dashboard', ext(DASH), put('max-content', row=2, h='end', v='end', b=52), pm('max-content', row=3, b=36))
    kids = [p.text('pub-t', '<h2>Then it’s public</h2>', 'heading-2', put('60%', row=1, b=16), pm(row=1, b=12)),
            p.text('pub-p', '<p>Reviewed readings go on a map anyone can open, with charts for every site and a download for Excel.</p>', 'paragraph-1', put('47%', row=2, b=52), {**pm(row=2, b=24), 'max-width':'620px'}), btn,
            p.image('pub-i', 'dash', put('100%', row=3), pm('190%', row=4), '1500 / 800', '1500 / 940', link=ext(DASH), shadow=SHADOW)]
    p.section('pub', p.ic('pub-ic', kids, 'min-content min-content 1fr', p.bg('pub-bg', SILT), (120,72,0,72), (68,24,0,24), rowsm='min-content '*3+'1fr'))
    # 7. Who
    btn = p.button('who-b', 'About the research', page('/research'), stk('max-content', 3), sm('max-content', 3), 'secondary')
    inner = p.ic('who-ic2', [p.text('who-t', '<h2>A small team, close to the water</h2>', 'heading-2', stk('46%', 1, 16), sm(n=1, b=12), color=LIME),
        p.text('who-p', '<p>This is the Water Quality Management Lab at Penn State, led by Dr. Femeena Pandara Valappil.</p>', 'paragraph-1', stk('38%', 2, 28), sm(n=2, b=24), color=LIME), btn], '1fr',
        p.bg('who-shade', 'transparent', gradient='linear-gradient(0deg, rgba(7,25,27,0.86) 0%, rgba(7,25,27,0.62) 36%, rgba(7,25,27,0) 78%)', mgradient='linear-gradient(0deg, rgba(7,25,27,0.92) 0%, rgba(7,25,27,0.72) 46%, rgba(7,25,27,0) 82%)'), (420,72,80,72), (330,24,52,24), section=False, stack=True)
    p.section('who', p.ic('who-ic', [p.box('who-copy', inner, put(v='end'), pm(v='end'))], '1fr', p.bg('who-photo', '#0A1F1E', 'buffer', focal=(50,64)), (0,0,0,0), (0,0,0,0)))
    p.fade('why-i', 'kit-i', 'lab-i', 'rev-i', 'pub-i')
    for c, sp in (('kit-1', 0.1), ('kit-2', 0.2)):
        p.anim.append({'trigger':'viewProgress','key':c,'selector':'.'+c,'effects':[{'key':c,'selector':'.'+c,'effectId':f'effects-{c}-par','fill':'both','rangeStart':{'name':'cover','offset':{'value':0,'unit':'percentage'}},'rangeEnd':{'name':'cover','offset':{'value':100,'unit':'percentage'}},'namedEffect':{'type':'ParallaxScroll','speed':sp}}]})
    return p

def repeater(p, c, prov, cols, item, gap=0, rowgap=0, sort=None):
    p.lay(c, put(row=2), pm(row=2))
    p.sty('.'+c, {'--preset':'list' if cols==1 else 'grid','--column-count':cols,'--items-per-row':'enabled','--column-gap':s(gap),'--row-gap':s(rowgap),'--row-min-height':'0px','--column-min-width':s(260 if cols==1 else 500)}, {'--column-count':1,'--row-gap':'36px' if cols>1 else '0px','--row-min-height':'0px','--column-min-width':'240px'})
    empty = p.ic(c+'-e', [p.text(c+'-et', '<p>Nothing here yet.</p>', 'paragraph-1', put(), pm())], '1fr', None, (0,0,0,0), (0,0,0,0), section=False)
    st = f' sort={{{json.dumps(sort)}}}' if sort else ''
    return lambda sec: f'<CmsProvider_{prov}{st} pageSize={{50}}>\n{sec}\n</CmsProvider_{prov}>', f'''<Repeater id="{c}" className="{c}" items={{ctx('items', {{ from: use{prov}, placeholder: ['#a', '#b', '#c'] }})}} isLoading={{ctx('pagination.isLoading', {{ from: use{prov} }})}} onLoadMore={{callback(ctx('pagination.loadMore', {{ from: use{prov} }}))}} renderItem={{item => (
{item}
)}} emptyStateContent={{{empty}}} />'''
def bound(p, c, field, slot, d, m, ph, tag='p', color=None):
    p.lay(c, d, m); q = {'font': f'var(--wst-{slot}-font)', 'color': color or f'var(--wst-{slot}-color)', 'letter-spacing': f'var(--wst-{slot}-letter-spacing)', 'text-decoration-line': f'var(--wst-{slot}-text-decoration)'}
    p.sty('.'+c, q)
    return f'''<WRichText id="{c}" className="{c}" richText={{fn(textToRichText, item.fields.{field}.value, textEnum('{tag}'), {{ placeholder: {{ id: 'dataItem-{c}', type: 'Builder.RichText', html: '<{tag}>{ph}</{tag}>' }} }})}} />'''
def rule(p, c, color='var(--wst-shade-2-color)'): p.sty('.'+c, {'--borderTopWidth':'1px','--borderTopStyle':'solid','--borderTopColor':color})
def cms(p, c, icj, wrap): p.section(c, icj); p.secs[-1] = (p.secs[-1][0], wrap(p.secs[-1][1]), None)

def research():
    p = Page('research', 'pgresearch', 'Research', ('Research | Watershed Watch', 'What Penn State’s Water Quality Management Lab studies in Pennsylvania’s streams, and how each reading is made.'))
    head(p, 'What changes the water, and what helps?', f'<p>The {a(LAB, "Water Quality Management Lab")} follows nutrients and sediment from the land into Pennsylvania’s streams. It is part of Penn State’s Department of Agricultural and Biological Engineering, and {a("https://abe.psu.edu/directory/fpp5057", "Dr. Femeena Pandara Valappil")} leads it.</p>')
    p.section('pic', p.ic('pic-ic', [p.image('pic-i', 'bank', put(), pm(), '2.35 / 1', '4 / 3', priority=True), cap(p, 'pic-c', 'A stabilized streambank with logs, rock and new plantings.', put('60%', row=2, l=72, t=14), pm(row=2, t=12, l=24))], 'min-content 1fr', p.bg('pic-bg', LIME), (0,0,0,0), (0,0,0,0)))
    T = [('Nutrients and sediment','How nitrogen, phosphorus and soil move through a stream, and how much the stream takes up along the way.'),('Conservation practices','What streamside trees, rebuilt banks and other farm and town practices do for water, soil and wildlife.'),('Land use and climate','How the way we use land, and a changing climate, shape the water downstream.'),('People','Outreach and citizen science, so people can look after the watershed they live in.')]
    kids = [p.text('th-t', '<h2>What the lab studies</h2>', 'heading-2', put('30%', row=1, span=4), pm(row=1, b=26))]
    for i,(h,t) in enumerate(T):
        c = f'th{i}'; ic = p.ic(c+'-ic', [p.text(c+'-t', f'<h3>{h}</h3>', 'heading-5', put('36%'), pm(row=1, b=6)), p.text(c+'-p', f'<p>{t}</p>', 'paragraph-1', put('58%', h='end'), {**pm(row=2),'max-width':'620px'})], '1fr', None, (26,0,30,0), (18,0,22,0), rowsm='min-content 1fr', section=False); rule(p, c+'-ic')
        kids.append(p.box(c, ic, put('62%', row=i+1, h='end'), pm(row=i+2)))
    p.section('themes', p.ic('themes-ic', kids, 'min-content '*3+'1fr', p.bg('themes-bg', LIME), (110,72,104,72), (60,24,48,24), rowsm='min-content '*4+'1fr'))
    # Method
    M = [('At the stream','The team measures temperature, pH, oxygen, conductivity, dissolved solids, depth and flow, and notes the weather and how clear the water is.'),('In the lab','Nitrate, phosphate, sulfate, chloride and sediment come from the bottle. Every result keeps its unit, its method and the time it was analyzed.'),('In review','Someone who didn’t collect or edit the visit approves it, asks for a correction or rejects it. A correction makes a new version. The first one is kept.'),('In public','Approved readings go on the dashboard with their units and sample dates.')]
    kids = [p.image('mt-i', 'rinse', put('50%', row=1, span=5, l=-72, v='stretch'), {**pm('114%', row=1, l=-24, b=40)}, '4 / 4.9', '4 / 3'),
            p.text('mt-t', '<h2>How a reading is made</h2>', 'heading-2', put('46%', row=1, h='end', b=22), pm(row=2, b=18), color=LIME)]
    for i,(h,t) in enumerate(M): kids.append(copy(p, f'mt{i}', h, P(t), put('46%', row=i+2, h='end', b=26 if i<3 else 0), pm(row=i+3, b=24 if i<3 else 0), hs='heading-5', tag='h3', on=LIME, gap=6))
    p.section('method', p.ic('method-ic', kids, 'min-content '*4+'1fr', p.bg('method-bg', POOL), (96,72,96,72), (0,24,56,24), rowsm='min-content '*5+'1fr'))
    # Limits
    kids = [copy(p, 'use', 'What a reading can tell you', P(f'Each reading is one sample from one visit. It shows what the water was like that day, and it isn’t continuous monitoring. It can’t tell you whether a stream is safe to drink from or swim in. For official assessments, see the EPA’s {a("https://mywaterway.epa.gov/","How’s My Waterway")}.'), put('38%', v='center'), pm(row=1, b=40), extra=p.button('use-b', 'See the readings', ext(DASH), stk('max-content', 3), sm('max-content', 3))),
            p.image('use-i', 'chart', put('56%', h='end', v='center'), pm(row=2), '2600 / 1629', radius=8, shadow=SHADOW, link=ext(DASH)), cap(p, 'use-c', 'Published water temperature readings on the dashboard.', put('56%', row=2, h='end', t=16), pm(row=3, t=12))]
    p.section('limits', p.ic('limits-ic', kids, 'min-content 1fr', p.bg('limits-bg', SILT), (110,72,100,72), (60,24,56,24), rowsm='min-content min-content 1fr'))
    # Projects
    item = p.ic('pj-i', [bound(p,'pj-t','title','heading-5',put('36%'),pm(row=1,b=6),'Project','h3'), bound(p,'pj-s','summary','paragraph-1',put('58%',h='end'),pm(row=2),'What the project looks at.')], '1fr', None, (26,0,28,0), (18,0,20,0), rowsm='min-content 1fr', section=False); rule(p, 'pj-i')
    wrap, rep = repeater(p, 'pj', 'Projects', 1, item)
    cms(p, 'projects', p.ic('projects-ic', [p.text('pj-h','<h2>Current projects</h2>','heading-2',put('60%',row=1,b=36),pm(row=1,b=20)), rep], 'min-content 1fr', p.bg('projects-bg',LIME), (110,72,64,72), (60,24,32,24)), wrap)
    # Publications
    p.lay('pb-b', put('max-content', row=1, h='end', v='start'), pm('max-content', row=4)); p.st.append('.pb-b {\n    --preset: baseButton;\n    @apply --button-tertiary;\n}\n.pb-b .label {\n    @apply --button-tertiary-label;\n}\n')
    pbtn = '''<Button id="pb-b" className="pb-b" label={"Read"} link={item.fields.link.value ?? { target: '_blank', href: 'https://doi.org' }} />'''
    item = p.ic('pb-i', [bound(p,'pb-t','title','heading-5',put('80%',row=1,b=8),pm(row=1,b=8),'Publication','h3'), bound(p,'pb-a','authors','paragraph-2',put('80%',row=2,b=2),pm(row=2,b=2),'Authors',color=MUTED), bound(p,'pb-j','journal','paragraph-2',put('80%',row=3),pm(row=3,b=10),'Journal',color=MUTED), pbtn], 'min-content min-content 1fr', None, (26,0,28,0), (18,0,20,0), rowsm='min-content min-content min-content 1fr', section=False); rule(p, 'pb-i')
    wrap, rep = repeater(p, 'pb', 'Publications', 1, item, sort=[{'fieldName':'year','order':'DESC'}])
    cms(p, 'pubs', p.ic('pubs-ic', [p.text('pb-h','<h2>Selected publications</h2>','heading-2',put('60%',row=1,b=36),pm(row=1,b=20)), rep], 'min-content 1fr', p.bg('pubs-bg',LIME), (64,72,96,72), (32,24,48,24)), wrap)
    p.section('about', p.ic('about-ic', [copy(p, 'ab', 'About this project', P('Watershed Watch is how the lab records and shares its stream visits. Parth Chougule designed and built it in the lab, with guidance from Dr. Pandara Valappil.', f'For people and news, visit the {a(LAB, "lab’s website")}.'), put('52%'), pm())], '1fr', p.bg('about-bg', SILT), (84,72,84,72), (48,24,48,24)))
    p.fade('mt-i', 'use-i')
    return p

def photographs():
    p = Page('photographs', 'pgphotos', 'Photographs', ('Photographs | Watershed Watch', 'Photographs from the lab’s visits to streams and farms in Pennsylvania.'))
    head(p, 'Photographs', '<p>From the lab’s visits to streams and farms in Pennsylvania. We leave out exact places.</p>')
    p.lay('gl-p', {**put(row=1,b=12),'aspect-ratio':'4 / 3'}, {**pm(row=1,b=8),'aspect-ratio':'4 / 3'}); p.sty('.gl-p', {'--border-radius':'0px'})
    ph = json.dumps({'name':'Photograph','uri':IMG['android'][0],'width':1600,'height':1200,'alt':'Photograph','type':'Builder.Image'})
    item = p.ic('gl-i', [f'<Image id="gl-p" className="gl-p" displayMode={{"fill"}} image={{item.fields.photo.value ?? {ph}}} />', bound(p,'gl-t','title','paragraph-2',put(row=2),pm(row=2),'Caption',color=HAZE)], 'min-content 1fr', None, (0,0,0,0), (0,0,0,0), section=False)
    wrap, rep = repeater(p, 'gl', 'Photographs', 2, item, gap=28, rowgap=60, sort=[{'fieldName':'order','order':'ASC'}])
    cms(p, 'grid', p.ic('grid-ic', [rep], 'min-content 1fr', p.bg('grid-bg',POOL), (0,72,120,72), (0,24,64,24)), wrap)
    return p

def prose(p, blocks, bg=LIME, c='bl', sec='body'):
    kids, n = [], len(blocks)
    for i,(h,t) in enumerate(blocks):
        k = f'{c}{i}'
        ic = p.ic(k+'-ic', [p.text(k+'-t', f'<h2>{h}</h2>', 'heading-4', put('32%'), pm(row=1, b=10)), p.text(k+'-p', t, 'paragraph-1', put('62%', h='end'), {**pm(row=2),'max-width':'620px'})], '1fr', None, (34,0,44,0), (24,0,30,0), rowsm='min-content 1fr', section=False); rule(p, k+'-ic')
        kids.append(p.box(k, ic, put(row=i+1), pm(row=i+1)))
    p.section(sec, p.ic(sec+'-ic', kids, 'min-content '*(n-1)+'1fr', p.bg(sec+'-bg',bg), (72,72,84,72), (32,24,40,24)))
PG = lambda *x: '<p>&nbsp;</p>'.join(f'<p>{t}</p>' for t in x)

def fieldapp():
    p = Page('field-app', 'pgfieldapp', 'Field app', ('Field app | Watershed Watch', 'How the field team records a stream visit on iPhone and Android, and how to get the app.'))
    head(p, 'The field app', '<p>The team uses it on iPhone and Android to record a stream visit. It keeps working when the signal doesn’t.</p>')
    S = [('i_site','Pick the site. The nearest ones come first.'),('i_visit','The date, time and position fill themselves in. Any of them can be corrected.'),('i_measure','Enter only what was measured. The rest stays empty.'),('i_status','Send it, then follow it through review.')]
    kids = []
    for i,(k,t) in enumerate(S):
        kids.append(phone(p, f'st{i}', k, put('21.5%', row=1, l=round(i*297.3)), pm('46%', row=1+2*(i//2), h=['start','end'][i%2])))
        kids.append(p.text(f'st{i}-p', f'<p>{t}</p>', 'paragraph-1', put('21.5%', row=2, l=round(i*297.3), t=24), {**pm('46%', row=2+2*(i//2), h=['start','end'][i%2], t=14, b=36 if i<2 else 0)}))
    kids.append(cap(p, 'st-c', 'iPhone screens, with practice records.', put(row=3, t=36), pm(row=5, t=24)))
    p.section('steps', p.ic('steps-ic', kids, 'min-content min-content 1fr', p.bg('steps-bg', SILT), (84,72,72,72), (48,24,44,24), rowsm='min-content '*4+'1fr'))
    prose(p, [('Get the app', PG('The app isn’t in the public stores. The project team invites people who collect for the lab, so ask them to add you.','<strong>iPhone.</strong> Open the invitation on your phone. It installs through TestFlight, Apple’s app for early versions.','<strong>Android.</strong> Open the testing link with the Google account you gave the team, then install from Google Play.')),
        ('At the stream', PG('<strong>No signal?</strong> Keep going. The visit stays on the phone and sends itself later.','<strong>The position won’t settle?</strong> Step away from tall banks and trees and give it a few seconds. You can also type it in or place it on a map. The record then says so.','<strong>Waiting on the lab?</strong> Turn on “Laboratory results pending” and choose “Save field collection for later.”')),
        ('On a computer', PG('Lab members finish the visit in the workspace, with the same account. Volunteers finish on the phone.','Found a mistake after sending? Message the reviewer from the visit. They can return it to you, and the first version stays on record.')),
        ('Your account', PG(f'You can delete your account in the app, under Account. {al("/privacy","Privacy")} explains what is kept.'))])
    kids = [copy(p, 'desk', 'Finish at a desk', P('Add lab results to a visit, bring in a spreadsheet or see what’s waiting for review.'), put('34%', v='center'), pm(row=1, b=36), on=LIME, extra=p.button('desk-b', 'Sign in to the workspace', ext(WORK), stk('max-content', 3), sm('max-content', 3), 'secondary')),
            p.image('desk-i', 'sheet', put('66%', h='end', v='center', r=-120), pm('150%', row=2), '2488 / 1244', radius=8, shadow=SHADOW), cap(p, 'desk-c', 'The lab’s spreadsheet, with practice records.', put('60%', row=2, l=456, t=18), pm(row=3, t=16), on=HAZE)]
    p.section('desk-s', p.ic('desk-ic0', kids, 'min-content 1fr', p.bg('desk-bg', POOL), (104,72,88,72), (56,24,48,24), rowsm='min-content min-content 1fr'))
    return p

def privacy():
    p = Page('privacy', 'pgprivacy', 'Privacy', ('Privacy | Watershed Watch', 'What Watershed Watch collects, keeps and publishes.'))
    head(p, 'Privacy', '<p>You don’t need an account to read this website or the dashboard. Field and lab work stays private until a reviewer approves it.</p>')
    prose(p, [('What gets published', PG('After approval we publish the site and its location, when the sample was collected and approved, and the approved measurements with their units.','We never publish names, email addresses, notes, review comments, drafts, rejected visits or test visits.')),
        ('This website', PG('The website runs on Wix. Like any web host, Wix receives your IP address and browser details, and sets the cookies it needs to run and protect the site. We don’t run advertising.','The dashboard loads maps and published readings from Esri’s ArcGIS services, and watershed boundaries from the US Geological Survey. Their privacy policies apply to those requests.')),
        ('The app and workspace', PG('Team members sign in with an account. A visit holds the site, the time, the phone’s position and its accuracy, the method and instrument, the conditions, the measurements and any notes.','Google Firebase handles sign-in and private storage. Collectors see their own visits. Lab members, reviewers and administrators see what their role needs. Edits keep a private history.')),
        ('Deleting your account', PG('In the app, open Account and choose Delete Account. That removes your sign-in, your profile and any drafts you never submitted.','Readings you submitted are part of the scientific record, so they stay. Your name and organization are replaced with “Former volunteer.”','If you can’t open the app, ask the project team to do it for you.')),
        ('Questions', PG(f'Contact the {a(LAB,"Water Quality Management Lab")}.'))])
    return p
def accessibility():
    p = Page('accessibility', 'pgaccess', 'Accessibility', ('Accessibility | Watershed Watch', 'How to use Watershed Watch with a keyboard, a screen reader or larger text, and what we haven’t checked yet.'))
    head(p, 'Accessibility', '<p>Everyone should be able to read the science. We work toward WCAG 2.2 level AA on this website and the dashboard.</p>')
    prose(p, [('The map', PG('Every site on the map is also in a list beside it, so you never need the map to find a reading. Each site has its own shape as well as its own color.')),
        ('Charts', PG('Choose Table to read any chart as a table. In a chart, the arrow keys move through it one reading at a time. You can also download the numbers.')),
        ('Photographs and screens', PG('Each one has a text description. Movement on this website is slight, and nothing plays by itself.')),
        ('What we haven’t checked', PG('We test with automatic tools and by keyboard. Nobody has yet done a full review with a screen reader, so we don’t claim to meet every requirement.')),
        ('Tell us', PG(f'If something doesn’t work for you, contact {a(LAB,"the lab")}. Say which page you were on and what you were trying to do.'))])
    return p

IMPORTS = {'Section':"import { Section } from '@wix/origami-system-components/Section'", 'InternalContainer':"import InternalContainer from '@wix/origami-system-components/InternalContainer'", 'Background':"import { Background } from '@origami-wrappers/wixSystemElements/background'",
 **{n: f"import {{ {n} }} from '@origami-wrappers/wixEditorElements/{n.lower()}'" for n in ['WRichText','Image','Button','BoxContainer','SvgImage','Repeater']}}
def structure(p):
    body = '\n'.join(x[1] for x in p.secs)
    imp = ["import Footer_kbgakgyt from '../../global/components/Footer_kbgakgyt'", "import Header_mb7ogqqn from '../../global/components/Header_mb7ogqqn'", "import { Page } from '@wix/origami-system-components/Page'"]
    imp += [v for k, v in IMPORTS.items() if '<'+k+' ' in body or k in ('Background',)]
    provs = [x for x in ('Projects','Publications','Photographs','Updates') if f'<CmsProvider_{x}' in body]
    for x in provs: imp += [f"import {{ CmsProvider_{x} }} from '@origami-wrappers/companionApp/cmsprovider_{x.lower()}'", f"import {{ useCmsContext as use{x} }} from '@origami-wrappers/companionApp/cmsprovider_{x.lower()}'"]
    rt = (['callback','ctx','fn','textEnum'] if provs else []) + (['svg'] if 'svg(' in body else [])
    if rt: imp.append(f"import {{ {', '.join(rt)} }} from '@wix/origami-runtime'")
    if 'media.getShapeUrl' in body: imp.append("import { media } from '@wix/sdk'")
    if 'textToRichText' in body: imp.append("import { textToRichText } from '@origami-wrappers/viewer_core_services/datatypeconversions'")
    bgd = lambda x: {'custom':True,'ref':{'type':'BackgroundMedia','color':'{color_11}','alignType':'top','fittingType':'fill','scrollType':'fixed',**x},'isPreset':True}
    data = {'type':'Page','id':p.pid,'title':p.title,'hideTitle':True,'icon':'','descriptionSEO':p.seo[1],'metaKeywordsSEO':'','pageTitleSEO':p.seo[0],'hidePage':False,'underConstruction':False,'tpaApplicationId':0,'pageSecurity':{'requireLogin':False},'pageBackgrounds':{'desktop':bgd({}),'mobile':{**bgd({'colorOverlay':'','colorOverlayOpacity':0}),'mediaSizing':'viewport'}},'translationData':{'uriSEOTranslated':False},'ignoreBottomBottomAnchors':True,'ogImage':''}
    return '\n'.join(imp) + f'''

export const Structure = () => (
    <Page
        id="{p.pid}"
        className="{p.pid}"
        data={{{json.dumps(data, ensure_ascii=False)}}}
        header={{<Header_mb7ogqqn id="comp-mb7ogqrp" className="comp-mb7ogqrp" />}}
        footer={{<Footer_kbgakgyt id="comp-kbgakxmn" className="comp-kbgakxmn" />}}
        backgroundLayer={{[<Background id="comp-muxt9fxx" className="comp-muxt9fxx" />]}}
    >
{body}
    </Page>
)
'''
def pagelayout(p):
    n = len(p.secs)
    slot = lambda c, r: f'.{c} {{\n    --spx-ref-width: 1265;\n    --spx-resolver-type: scale;\n    height: auto;\n    min-width: 0px;\n    min-height: --spx(0);\n    max-width: 99999px;\n    max-height: 99999px;\n    grid-row: {r} / {r+1};\n    grid-column: 1 / 2;\n    align-self: stretch;\n    justify-self: stretch;\n    display: grid;\n    grid-template-columns: 1fr;\n    grid-template-rows: 1fr;\n    padding-top: --spx(0);\n    padding-bottom: --spx(0);\n    padding-left: --spx(0);\n    padding-right: --spx(0);\n}}\n'
    return f'.{p.pid} {{\n    --spx-ref-width: 1265;\n    --spx-resolver-type: scale;\n    height: auto;\n    display: grid;\n    grid-template-columns: minmax(0px, 1fr);\n    grid-template-rows: {" ".join(["auto"]*(n+2))};\n    overflow-x: clip;\n    overflow-y: clip;\n    --spx-stopper-max: var(--scaling_stopper_max, 9999px);\n}}\n' + slot('comp-mb7ogqrp',1) + slot('comp-kbgakxmn',n+2) + '.comp-muxt9fxx {\n    --spx-ref-width: 1280;\n    --spx-resolver-type: scale;\n    width: auto;\n    height: auto;\n    align-self: stretch;\n    justify-self: stretch;\n    grid-row: 1 / -1;\n    grid-column: 1 / -1;\n}\n'


CHANNEL = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1280 132" preserveAspectRatio="none"><path fill="#F0F0EA" d="M0 0H1280V20C1220 15 1168 27 1106 22 1030 16 1000 25 952 24 915 23 902 39 880 52 861 63 842 61 818 78 792 96 772 90 738 104 702 118 676 107 640 114 606 120 588 103 556 100 522 96 512 78 484 68 455 58 449 38 418 30 380 21 340 29 286 25 214 20 150 31 92 25 52 21 26 25 0 23Z"/><g stroke="#0B2A2D" stroke-width="1.5" stroke-opacity=".5"><path fill="none" d="M424 34H894"/>'+''.join(f'<path fill="none" d="M{x} 34V{y}"/>' for x,y in ((484,66),(556,98),(640,112),(738,102),(818,76)))+'</g></svg>'

if __name__ == '__main__':
    out = sys.argv[1]; shutil.rmtree(out, ignore_errors=True); os.makedirs(out+'/public/icons')
    for f in (home, research, photographs, fieldapp, privacy, accessibility):
        p = f(); d = f'{out}/src/pages/{p.slug}'; os.makedirs(d+'/servicesConfigs')
        open(d+'/structure.jsx','w').write(structure(p)); open(d+'/layout.css','w').write(pagelayout(p)+p.css('l'))
        open(d+'/style.css','w').write('.comp-muxt9fxx {\n    --spx-ref-width: 1280;\n    --spx-resolver-type: scale;\n    --backgroundColor: var(--wst-base-1-color);\n    --backgroundImage: none;\n}\n'+p.css('s'))
        json.dump({'export':{}, 'components':{c:{'anchors':{'type':'AnchorInfo','id':'anchors-'+p.pid+'-'+c,'name':n}} for c,_,n in p.secs if n}}, open(d+'/unmapped.json','w'), indent=2)
        if p.anim:
            open(d+'/servicesConfigs/interactions.ts','w').write("import type {IInteractionsServiceConfig} from '@wix/site-service-interactions'\n\nexport const interactions: IInteractionsServiceConfig = "+json.dumps({'effects':{},'interactions':p.anim},indent=4)+'\n')
            open(d+'/servicesConfigs/index.ts','w').write("import {interactions} from './interactions'\n\nexport default {\n    '@wix/site-service-interactions': interactions\n}\n")
        else: open(d+'/servicesConfigs/index.ts','w').write('export default {}\n')
    open(out+'/public/icons/channel.svg','w').write(CHANNEL)
    shutil.copy(HERE+'/logo.svg', out+'/public/icons/logo.svg')
    # Footer
    b = Bundle(); al0 = lambda u,t: f'<a href="{u}" target="_self">{t}</a>'; a0 = lambda u,t: f'<a href="{u}" target="_blank" rel="noreferrer noopener">{t}</a>'
    kids = [b.text('ft-a','<p>Stream research in Penn State’s Water Quality Management Lab.</p>','heading-4',put('34%',row=1,b=64),pm(row=1,b=30),color=LIME),
     b.text('ft-b',P(al0('/research','Research'),al0('/photographs','Photographs'),al0('/field-app','Field app')),'paragraph-2',put('16%',row=1,l=640),pm('46%',row=2,b=30),color=LIME),
     b.text('ft-c',P(a0(DASH,'Public dashboard'),a0(WORK,'Team sign-in'),a0(LAB,'The lab’s website')),'paragraph-2',put('20%',row=1,h='end',r=40),pm('50%',row=2,h='end',b=30),color=LIME),
     b.text('ft-d',f'<p>A project site, not the official website of Penn State. {al("/privacy","Privacy")} and {al("/accessibility","accessibility")}. Map data from USGS and Esri.</p>','paragraph-3',put('70%',row=2),pm(row=3),color=HAZE)]
    ic = b.ic('comp-mdr13kdg', kids, 'min-content 1fr', b.bg('comp-mdr17w8k','#07191B'), (72,72,40,72), (52,24,36,24), rowsm='min-content min-content 1fr')
    os.makedirs(out+'/footer', exist_ok=True)
    open(out+'/footer/structure.jsx','w').write("import { Footer } from '@wix/origami-system-components/Footer'\nimport { FooterSection } from '@wix/origami-system-components/FooterSection'\n"+'\n'.join(IMPORTS[k] for k in ('WRichText','Background','InternalContainer'))+'\n\nexport const Structure = ({ id, className }) => (\n    <Footer id={id} className={className}>\n        <FooterSection id="comp-kbgakgyt" className="comp-kbgakgyt">\n'+ic+'\n        </FooterSection>\n    </Footer>\n)\n')
    o={'width':'auto','height':'auto','min-width':'0px','min-height':'0px','max-width':'99999px','max-height':'99999px','grid-row':'3 / 4','grid-column':'1 / 2','align-self':'stretch','justify-self':'stretch'}
    b.lay('comp-kbgakgyt',o,o); open(out+'/footer/layout.css','w').write(b.css('l')); open(out+'/footer/style.css','w').write(b.css('s'))
    json.dump({'name':'Custom Main Menu','items':[{'label':l,'link':{'target':t,'href':h}} for l,t,h in (('Research','_self','/research'),('Photographs','_self','/photographs'),('Field app','_self','/field-app'),('Dashboard','_self',DASH))]}, open(out+'/menu.json','w'), indent=4)
    shutil.copy(HERE+'/apply.mjs', out)
