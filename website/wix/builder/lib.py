"""Writes native Studio Two pages (structure.jsx, layout.css, style.css) from a short description."""
import json
D, M = 1280, 390
MQ = '--variants-mqxfr2bo1'
import os
HERE = os.path.dirname(os.path.abspath(__file__))
RAW = 'https://raw.githubusercontent.com/UnbrokenMango21/watershed-watch/design/wix-website/website/wix/media/web/'
IDS = json.load(open(HERE+'/media.json')) if os.path.exists(HERE+'/media.json') else {}
IMG = {k: (IDS.get(f, RAW+f), w, h, a) for k, (f, w, h, a) in {
 'hero': ('ww-sampling-upstream-wide.jpg',2560,1120,'A researcher in waders bends into a narrow winter stream to collect a water sample. Bare trees, patches of snow and a pasture surround the water.'),
 'upstream': ('ww-sampling-upstream.jpg',2400,1800,'A person crouches in a narrow stream between bare trees and a pasture, collecting a water sample.'),
 'wading': ('ww-wading-measurement.jpg',2400,1800,'Two field team members stand in a clear, fast stream. One holds a measuring rod upright while a tape line stretches across the water.'),
 'bottle': ('ww-sample-bottle.jpg',2400,1800,'A field team member in waders bends into a stream to fill a sample bottle.'),
 'meter': ('ww-meter-case.jpg',2400,1800,'A handheld water quality meter in an open case sits on rocks while a team member samples a small stony stream.'),
 'rinse': ('ww-rinse-and-sample.jpg',2400,1800,'A team member pours from a wash bottle into a small vial while another samples the stream beside a pasture with cattle.'),
 'buffer': ('ww-riparian-buffer.jpg',2400,1800,'A clear stream runs past a wooded bank where shrubs are leafing out in early spring.'),
 'farm': ('ww-farmland-valley.jpg',2400,1800,'Green and plowed fields lead to white farm buildings and a wooded ridge under an overcast sky.'),
 'bank': ('ww-streambank-stabilization.jpg',2400,1800,'A straight stream channel lined with logs and rock, with young trees in green shelters on both banks and a small bridge behind.'),
 'i_site': ('ww-iphone-05-site-picker.jpg',900,1957,'The iPhone app’s site list, with a map of practice sites and the nearest ones first.'),
 'i_visit': ('ww-iphone-06-visit-details.jpg',900,1957,'A practice visit on the iPhone, with its date, time and GPS position.'),
 'i_method': ('ww-iphone-07-method.jpg',900,1957,'The iPhone app asks how a practice observation was measured, such as with a field instrument or in a laboratory.'),
 'i_measure': ('ww-iphone-08-measurements-keyboard.jpg',900,1957,'Typing a practice water temperature of 18.5 degrees Celsius on the iPhone.'),
 'i_review': ('ww-iphone-10-review.jpg',900,1957,'The iPhone app’s last check before a practice visit is sent.'),
 'i_status': ('ww-iphone-11-status.jpg',900,1957,'A practice visit on the iPhone, saved, received and waiting for a reviewer.'),
 'dash': ('ww-dashboard-home.jpg',2600,1444,'The public dashboard, with sampling sites on a map of Central Pennsylvania, a chart of water temperature and the latest readings at one site.'),
 'chart': ('ww-dashboard-temperature-2.jpg',1596,1368,'A dashboard chart of water temperature at five sites from February to September 2025. It climbs through spring, peaks in summer and falls again.'),
}.items()}
IMG['android'] = ('898234_1737c20bea8b4a1bb604837c0e4b542c~mv2.png',1080,2400,'The Android app on a phone, showing a practice water temperature of 11.4 degrees Celsius.')
IMG['sheet'] = ('898234_d7ebd34c5a8246da9b2c273de5260d38~mv2.png',2488,1244,'The lab spreadsheet, with a row for each practice visit and a column for each measurement.')
IMG['panel'] = ('898234_60373beac99e4a28b71e25c55b7e6419~mv2.png',1260,2040,'The review panel, where a reviewer approves a practice visit, asks for a correction or rejects it.')
def rules(d): return ''.join(f'    {k}: {v};\n' for k, v in d.items())
def ref(w): return {'--spx-ref-width': w, '--spx-resolver-type': 'scale'}
def s(n): return f'--spx({n})'
class Bundle:
    def __init__(b): b.l=[]; b.lm=[]; b.st=[]; b.sm=[]; b.anim=[]
    def lay(b, c, d, m, inner=None, innerm=None):
        def block(sel, w, o, i, pad=''):
            t = f'{sel} {{\n' + rules({**ref(w), **o})
            if i: t += '    @origami-target internal-container-content-wrapper {\n' + ''.join('    '+x+'\n' for x in rules(i).splitlines()) + '    }\n'
            return t + '}\n'
        b.l.append(block('.'+c, D, d, inner)); b.lm.append(block('.'+c, M, m, innerm if innerm is not None else inner))
    def sty(b, sel, d, m=None):
        b.st.append(f'{sel} {{\n' + rules({**ref(D), **d}) + '}\n')
        if m: b.sm.append(f'{sel} {{\n' + rules({**ref(M), **m}) + '}\n')
    def css(b, kind):
        a, m = (b.l, b.lm) if kind == 'l' else (b.st, b.sm)
        return ''.join(a) + (f'@media ({MQ}) {{\n' + ''.join('    '+x+'\n' for x in ''.join(m).splitlines()) + '}\n' if m else '')
    # placement of a leaf: w %, row, h align (start/end/center), v align, margins t b l r
    @staticmethod
    def put(w='100%', row=1, h='start', v='start', t=0, b=0, l=0, r=0, extra=None, span=1, unit=s):
        d = {'width': w, 'height': 'auto', 'min-width': '0px', 'min-height': '0px', 'grid-row': f'{row} / {row+span}', 'grid-column': '1 / 2', 'align-self': v, 'justify-self': h,
             'margin-top': unit(t), 'margin-bottom': unit(b), 'margin-left': unit(l), 'margin-right': unit(r), 'position': 'relative'}
        return {**d, **(extra or {})}
    @staticmethod
    def stk(w='100%', n=1, b=0, unit=s):
        return {'width': w, 'height': 'auto', 'min-width': '0px', 'min-height': '0px', 'align-self': 'start', 'order': n, 'margin-top': unit(0), 'margin-bottom': unit(b), 'margin-left': unit(0), 'margin-right': unit(0), 'position': 'relative'}
    def text(b, c, html, slot, d, m, color=None, align=None):
        b.lay(c, d, m)
        q = {'font': f'var(--wst-{slot}-font)', 'color': color or f'var(--wst-{slot}-color)', 'letter-spacing': f'var(--wst-{slot}-letter-spacing)', 'text-decoration-line': f'var(--wst-{slot}-text-decoration)'}
        if align: q['text-align'] = align
        b.sty('.'+c, q)
        return f'<WRichText id="{c}" className="{c}" richText={{{json.dumps({"html": html, "id": "dataItem-"+c, "type": "Builder.RichText"}, ensure_ascii=False)}}} />'
    def image(b, c, key, d, m, ratio, mratio=None, radius=0, shadow=None, link=None, priority=False, frame=False):
        u, w, h, alt = IMG[key]
        b.lay(c, {**d, 'aspect-ratio': ratio}, {**m, 'aspect-ratio': mratio or ratio})
        q = {'--border-radius': f'{radius}px'}
        if shadow: q['--box-shadow'] = shadow
        if frame: q.update({'--border-width':'6px','--border-style':'solid','--border-color':'#07191B'})
        b.sty('.'+c, q)
        data = json.dumps({'name': key+'.jpg', 'uri': u, 'width': w, 'height': h, 'alt': alt, 'type': 'Builder.Image'})
        return f'<Image id="{c}" className="{c}" displayMode={{"fill"}} image={{{data}}}' + (f' link={{{json.dumps(link)}}}' if link else '') + (' priority={"high"}' if priority else '') + ' />'
    def button(b, c, label, link, d, m, kind='primary'):
        b.lay(c, d, m)
        b.st.append(f'.{c} {{\n    --preset: baseButton;\n    @apply --button-{kind};\n}}\n.{c} .label {{\n    @apply --button-{kind}-label;\n}}\n')
        return f'<Button id="{c}" className="{c}" label={{{json.dumps(label, ensure_ascii=False)}}} link={{{json.dumps(link)}}} />'
    def bg(b, c, color, image=None, media=1, focal=(50,50), gradient='none', opacity=1, mgradient=None):
        o = {'width':'auto','height':'auto','align-self':'stretch','justify-self':'stretch','grid-row':'1 / -1','grid-column':'1 / -1','position':'relative'}
        b.lay(c, o, o)
        q = {'--backgroundColor': color, '--backgroundImage': gradient, '--backgroundColorOpacity': opacity}
        if image: q['--backgroundMediaOpacity'] = media
        b.sty('.'+c, q, {'--backgroundImage': mgradient} if mgradient else None)
        x = ''
        if image:
            u, w, h, alt = IMG[image]
            x = f' fittingType="fill" focalPoint={{{{ x: {focal[0]}, y: {focal[1]} }}}} image={{{json.dumps({"name": image+".jpg", "uri": u, "width": w, "height": h, "alt": alt, "type": "Builder.Image"})}}}'
        return f'<Background id="{c}" className="{c}"{x} />'
    def ic(b, c, kids, rows, bgjsx, pad, mpad, rowsm=None, minh=0, minhm=0, cols='minmax(0px, 1fr)', colsm='minmax(0px, 1fr)', section=True, extra=None, stack=False):
        def inner(r, p, px, cols):
            f = (lambda n: f'{n}px') if px else s
            return {'position':'relative','display':'grid','grid-template-columns':cols,'grid-template-rows':r,'padding-top':f(p[0]),'padding-right':f(p[1]),'padding-bottom':f(p[2]),'padding-left':f(p[3]), **({'--content-max-width':'var(--contentMaxWidth, 99999999999px)'} if section else {})}
        if stack:
            def inner(r, p, px, cols):
                f = (lambda n: f'{n}px') if px else s
                return {'position':'relative','display':'flex','flex-direction':'column','padding-top':f(p[0]),'padding-right':f(p[1]),'padding-bottom':f(p[2]),'padding-left':f(p[3])}
        o = lambda h: ({'width':'100%','min-height': h} if section else {'min-width': s(0)})
        b.lay(c, o(s(minh) if minh else '0px'), o(f'{minhm}px' if minhm else '0px'), inner(rows, pad, False, cols), inner(rowsm or rows, mpad, True, colsm))
        g = f' backgroundLayer={{[{bgjsx}]}}' if bgjsx else ''
        return f'<InternalContainer id="{c}" className="{c}"{g}>\n' + '\n'.join(kids) + '\n</InternalContainer>'
    def box(b, c, icjsx, d, m):
        b.lay(c, d, m)
        return f'<BoxContainer id="{c}" className="{c}" children={{{icjsx}}} />'
    def fade(b, *cs, kind='FadeIn', dur=500):
        for c in cs: b.anim.append({'trigger':'viewEnter','key':c,'selector':'.'+c,'params':{'threshold':0.15},'effects':[{'key':c,'selector':'.'+c,'effectId':f'effects-{c}-in','fill':'backwards','duration':dur,'easing':'quadOut','namedEffect':{'type':kind}}]})
class Page(Bundle):
    def __init__(p, slug, pid, title, seo): super().__init__(); p.slug, p.pid, p.title, p.seo, p.secs = slug, pid, title, seo, []
    def section(p, c, icjsx, anchor=None):
        n = len(p.secs) + 2
        o = {'width':'auto','height':'auto','min-width':'0px','min-height':'0px','grid-row':f'{n} / {n+1}','grid-column':'1 / 2','align-self':'stretch','justify-self':'stretch','position':'relative'}
        p.lay(c, o, o); p.secs.append((c, f'<Section id="{c}" className="{c}">\n{icjsx}\n</Section>', anchor))
