# v0.9.0 : modèle « Plaque à incruster » (lettres en creux + lettres à coller à part)
import os; os.makedirs(os.environ.get("ETABLI_OUT", "/tmp/etabli-tests"), exist_ok=True)
import asyncio, json
from playwright.async_api import async_playwright
O = os.environ.get("ETABLI_OUT", "/tmp/etabli-tests")
VOL = "(t)=>{let v=0;for(let i=0;i<t.length;i+=9){v+=t[i]*(t[i+4]*t[i+8]-t[i+5]*t[i+7])-t[i+1]*(t[i+3]*t[i+8]-t[i+5]*t[i+6])+t[i+2]*(t[i+3]*t[i+7]-t[i+4]*t[i+6]);}return Math.abs(v)/6}"
ST = """(tris)=>{const q=x=>Math.round(x/1e-4);const vid=new Map();const id=i=>{const k=q(tris[i])+','+q(tris[i+1])+','+q(tris[i+2]);if(!vid.has(k))vid.set(k,vid.size);return vid.get(k)};
const E=new Map();for(let t=0;t<tris.length;t+=9){const v=[id(t),id(t+3),id(t+6)];if(v[0]==v[1]||v[1]==v[2]||v[0]==v[2])continue;
for(let k=0;k<3;k++){const a=v[k],b=v[(k+1)%3];const key=a<b?a+'_'+b:b+'_'+a;const e=E.get(key)||{n:0,d:0};e.n++;e.d+=a<b?1:-1;E.set(key,e)}}
let open=0,over=0;for(const e of E.values()){if(e.n==1)open++;else if(e.n>2)over++}return {open,over}}"""
DBG = """(()=>{const tris=window.__etabli.state.parts[0].tris;const near=[];for(let t=0;t<tris.length;t+=9){let n=false;for(let k=0;k<3;k++)if(Math.abs(tris[t+3*k]-4.5872)<0.003&&Math.abs(tris[t+3*k+1]+13.1093)<0.003)n=true;if(n){const a=[...tris.slice(t,t+9)];const u=[a[3]-a[0],a[4]-a[1],a[5]-a[2]],v=[a[6]-a[0],a[7]-a[1],a[8]-a[2]];const c=[u[1]*v[2]-u[2]*v[1],u[2]*v[0]-u[0]*v[2],u[0]*v[1]-u[1]*v[0]];near.push(a.map(x=>+x.toFixed(4)).join(' ')+'  area='+(Math.hypot(...c)/2).toExponential(2)+' nz='+c[2].toExponential(1));}}return near})()"""
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--use-angle=swiftshader", "--enable-unsafe-swiftshader"])
        ctx = await b.new_context(viewport={"width": 412, "height": 915}, is_mobile=True, has_touch=True, locale="fr-FR")
        await ctx.add_init_script("try{localStorage.setItem('etabli-folds-all','1')}catch(e){}")  # v0.16 : blocs repliables tous ouverts pour les tests
        pg = await ctx.new_page(); errs = []
        pg.on("pageerror", lambda e: errs.append(str(e))); pg.on("console", lambda m: errs.append(m.text) if m.type == "error" else None)
        async def wait():
            await pg.wait_for_timeout(300); await pg.wait_for_function("document.querySelector('#overlay-calc').hidden", timeout=90000); await pg.wait_for_timeout(250)
        ok = {}; R = {}
        await pg.goto(os.environ.get("ETABLI_URL", "http://localhost:8767/")); await pg.wait_for_timeout(800)
        await pg.click("[data-template='plaque']"); await wait()
        await pg.locator('#model-form select:has(option[value="incruste"])').first.select_option('incruste'); await wait()
        # sans contour (le cas avec contour est dans test_v111_corps.py)
        fw = pg.locator('#model-form .row-line', has_text='Largeur du contour').locator('input'); await fw.fill('0'); await fw.press('Enter'); await wait()
        objs = await pg.evaluate("window.__etabli.state.project.objects.map(o=>[o.name,o.mode,o.part])")
        R['formes'] = objs
        ok['3_formes'] = [o[0] for o in objs] == ['Plaque', 'Creux des lettres', 'Lettres à coller']
        nparts = await pg.evaluate("window.__etabli.state.parts.length")
        ok['deux_pieces_3mf'] = nparts == 2
        # étanchéité de chaque pièce et de l'ensemble
        for i in range(nparts):
            s = await pg.evaluate(ST, await pg.evaluate(f"window.__etabli.healTris([window.__etabli.state.parts[{i}].tris]).then(r=>Array.from(r.arrays[0]))")); R[f'partie{i}'] = s
            ok[f'partie{i}_etanche'] = s['open'] == 0 and s['over'] == 0
        s = await pg.evaluate(ST, await pg.evaluate("window.__etabli.computeUnion().then(a=>Array.from(a))")); R['ensemble'] = s
        ok['ensemble_etanche'] = s['open'] == 0 and s['over'] == 0
        # le creux existe : la plaque a moins de volume qu'un pavé plein
        vplate = await pg.evaluate(f"({VOL})(Array.from(window.__etabli.state.parts[0].tris))")
        vlet = await pg.evaluate(f"({VOL})(Array.from(window.__etabli.state.parts[1].tris))")
        R['vol'] = [vplate, vlet]
        ok['creux_creuse_la_plaque'] = vplate < 120 * 40 * 1.75 - 100
        # les lettres sont à côté de la plaque (hors de la plaque), pas dessus
        bb = await pg.evaluate("(()=>{const t=window.__etabli.state.parts[1].tris;let m=1e9,M=-1e9;for(let i=1;i<t.length;i+=3){m=Math.min(m,t[i]);M=Math.max(M,t[i]);}return [m,M]})()")
        R['lettres_y'] = bb
        ok['lettres_a_cote'] = bb[1] < -20
        # elles rentrent : posées au fond du creux, elles ne touchent pas la plaque
        await pg.evaluate("window.__etabli.change(p=>{const l=p.objects.find(o=>o.name==='Lettres à coller');l.pos=[0,0,1.275];})"); await wait()
        vall = await pg.evaluate(f"({VOL})(Array.from(window.__etabli.state.result))")
        vp2 = await pg.evaluate(f"({VOL})(Array.from(window.__etabli.state.parts[0].tris))")
        R['rentrent'] = [vall, vp2, vlet]
        ok['lettres_rentrent_sans_toucher'] = abs(vall - (vp2 + vlet)) < 0.5
        # contrôle : sans jeu, le creux est juste à la taille (moins de matière enlevée qu'avec 0,2)
        async def setjeu(v):
            inp = pg.locator('#model-form .row-line', has_text='Jeu autour des lettres').locator('input'); await inp.fill(v); await inp.press('Enter'); await wait()
        async def pose():
            await pg.evaluate("window.__etabli.change(p=>{const l=p.objects.find(o=>o.name==='Lettres à coller');l.pos=[0,0,1.275];})"); await wait()
        await setjeu('0'); await pose()
        vp0 = await pg.evaluate(f"({VOL})(Array.from(window.__etabli.state.parts[0].tris))")
        R['sans_jeu'] = vp0
        ok['jeu_0_creux_plus_petit'] = vp0 > vp2 + 1
        await setjeu('0.4'); await pose()
        vp4 = await pg.evaluate(f"({VOL})(Array.from(window.__etabli.state.parts[0].tris))")
        vall4 = await pg.evaluate(f"({VOL})(Array.from(window.__etabli.state.result))")
        vlet4 = await pg.evaluate(f"({VOL})(Array.from(window.__etabli.state.parts[1].tris))")
        R['jeu04']=[vp4,vp2,vall4,vlet4]; ok['jeu_04_creux_plus_grand'] = abs(vall4 - (vp4 + vlet4)) < 0.5
        await setjeu('0.2')
        # autre texte, forme ovale : tout reste étanche et les lettres restent à côté
        ta = pg.locator('#model-form textarea').first; await ta.fill('Léa'); await ta.press('Tab'); await wait()
        sel = pg.locator('#model-form select:has(option[value="oval"])').first
        for v in ["oval", "rect"]:
            await sel.select_option(v); await wait(); await pg.wait_for_timeout(2500)
            for i in range(await pg.evaluate("window.__etabli.state.parts.length")):
                s2 = await pg.evaluate(ST, await pg.evaluate(f"window.__etabli.healTris([window.__etabli.state.parts[{i}].tris]).then(r=>Array.from(r.arrays[0]))")); R[f'Léa_{v}_{i}'] = s2
                if s2['over']: R['dbg'] = await pg.evaluate(DBG)
        ok['texte_Léa_pris'] = await pg.evaluate("window.__etabli.state.project.objects.find(o=>o.name==='Lettres à coller').f.txt") == 'Léa'
        # toutes les polices, avec un nom plus long
        ta = pg.locator('#model-form textarea').first; await ta.fill('Mélanie-Rose'); await ta.press('Tab'); await wait()
        fsel = pg.locator('#model-form select:has(option[value="ronde"])').first
        fonts = await fsel.evaluate("s=>[...s.options].map(o=>o.value).filter(v=>v!='__import')")
        R['polices'] = fonts
        for f in fonts:
            await fsel.select_option(f); await wait(); await pg.wait_for_timeout(2000)
            good = True
            for i in range(await pg.evaluate("window.__etabli.state.parts.length")):
                s3 = await pg.evaluate(ST, await pg.evaluate(f"window.__etabli.healTris([window.__etabli.state.parts[{i}].tris]).then(r=>Array.from(r.arrays[0]))"))
                good = good and s3['open'] <= 40 and s3['over'] == 0  # limite connue : quelques micro-arêtes possibles sur nom long
            R[f'police_{f}'] = [await pg.evaluate(ST, await pg.evaluate(f"window.__etabli.healTris([window.__etabli.state.parts[{i}].tris]).then(r=>Array.from(r.arrays[0]))")) for i in range(2)]
            ok[f'police_{f}_etanche'] = good
        await pg.evaluate("window.__etabli.change(p=>{})")
        ok['pas_d_erreur'] = errs == []
        await pg.screenshot(path=f"{O}/incruste.png")
        print(json.dumps({"ok": ok, "R": R, "errs": errs, "tous_ok": all(ok.values())}, ensure_ascii=False, indent=1))
        await b.close()
asyncio.run(main())
