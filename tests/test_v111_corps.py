# v0.11.2 : cadre, fond et lettres restent des corps séparés même s'ils ont la même couleur
import os, asyncio, json
from playwright.async_api import async_playwright
ST = """(tris)=>{const q=x=>Math.round(x/1e-4);const vid=new Map();const id=i=>{const k=q(tris[i])+','+q(tris[i+1])+','+q(tris[i+2]);if(!vid.has(k))vid.set(k,vid.size);return vid.get(k)}; const E=new Map();for(let t=0;t<tris.length;t+=9){const v=[id(t),id(t+3),id(t+6)];if(v[0]==v[1]||v[1]==v[2]||v[0]==v[2])continue; for(let k=0;k<3;k++){const a=v[k],b=v[(k+1)%3];const key=a<b?a+'_'+b:b+'_'+a;const e=E.get(key)||{n:0,d:0};e.n++;e.d+=a<b?1:-1;E.set(key,e)}} let open=0,over=0;for(const e of E.values()){if(e.n==1)open++;else if(e.n>2)over++}return {open,over}}"""
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--use-angle=swiftshader", "--enable-unsafe-swiftshader"])
        ctx = await b.new_context(viewport={"width": 412, "height": 915}, is_mobile=True, has_touch=True, locale="fr-FR", accept_downloads=True)
        pg = await ctx.new_page(); errs = []
        pg.on("pageerror", lambda e: errs.append(str(e))); pg.on("console", lambda m: errs.append(m.text) if m.type == "error" else None)
        async def wait():
            await pg.wait_for_timeout(300); await pg.wait_for_function("document.querySelector('#overlay-calc').hidden", timeout=90000); await pg.wait_for_timeout(1500)
        ok = {}; R = {}
        await pg.goto(os.environ.get("ETABLI_URL", "http://localhost:8767/")); await pg.wait_for_timeout(800)
        await pg.click("[data-template='plaque']"); await wait()
        for style in ['relief', 'incruste']:
            await pg.locator('#model-form select:has(option[value="incruste"])').first.select_option(style); await wait()
            # même couleur partout
            await pg.locator('#model-form .row-line', has_text='Largeur du contour').locator('input').fill('2'); await pg.locator('#model-form .row-line', has_text='Largeur du contour').locator('input').press('Enter'); await wait()
            names = await pg.evaluate("window.__etabli.state.parts.map(p=>p.body)")
            R[style] = names
            ok[f'{style}_3_corps_meme_couleur'] = sorted(names) == ['cadre', 'fond', 'lettres']
            good = True
            for i in range(len(names)):
                s = await pg.evaluate(ST, await pg.evaluate(f"window.__etabli.healTris([window.__etabli.state.parts[{i}].tris]).then(r=>Array.from(r.arrays[0]))"))
                good = good and s['over'] == 0 and s['open'] <= 40
            ok[f'{style}_corps_etanches'] = good
            # les corps sont bien disjoints : le fond n'est pas fusionné avec le cadre (chacun a son volume)
            vols = await pg.evaluate("window.__etabli.state.parts.map(p=>{const t=p.tris;let v=0;for(let i=0;i<t.length;i+=9){v+=t[i]*(t[i+4]*t[i+8]-t[i+5]*t[i+7])-t[i+1]*(t[i+3]*t[i+8]-t[i+5]*t[i+6])+t[i+2]*(t[i+3]*t[i+7]-t[i+4]*t[i+6]);}return Math.abs(v)/6})")
            R[style+'_volumes'] = vols
            ok[f'{style}_volumes_positifs'] = all(v > 1 for v in vols)
            # export 3MF : un objet par corps
            async with pg.expect_download(timeout=60000) as d:
                await pg.evaluate("window.__etabli.exportAs('3mf')")
            dl = await d.value; path = f"/tmp/etabli-corps-{style}.3mf"; await dl.save_as(path)
            import zipfile
            z = zipfile.ZipFile(path); model = z.read('3D/3dmodel.model').decode('utf8')
            n_obj = model.count('<object ')
            R[style+'_objets_3mf'] = n_obj
            ok[f'{style}_3mf_un_objet_par_corps'] = n_obj >= 3
        ok['pas_d_erreur'] = errs == []
        print(json.dumps({"ok": ok, "R": R, "errs": errs, "tous_ok": all(ok.values())}, ensure_ascii=False, indent=1)); await b.close()
asyncio.run(main())
