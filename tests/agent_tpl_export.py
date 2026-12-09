import os; os.makedirs(os.environ.get("ETABLI_OUT", "/tmp/etabli-tests"), exist_ok=True)
# Agent : modèles (valeurs extrêmes refusées proprement, détacher), plaque cadre 0, export STL/3MF multicolore avec trous
import asyncio, json, sys, zipfile, io, struct, re
from playwright.async_api import async_playwright
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--use-angle=swiftshader","--enable-unsafe-swiftshader"])
        ctx = await b.new_context(viewport={"width":412,"height":915}, device_scale_factor=2.6, is_mobile=True, has_touch=True, accept_downloads=True, locale="fr-FR")
        await ctx.add_init_script("try{localStorage.setItem('etabli-folds-all','1')}catch(e){}")  # v0.16 : blocs repliables tous ouverts pour les tests
        pg = await ctx.new_page(); errs=[]
        pg.on("pageerror", lambda e: errs.append(str(e))); pg.on("console", lambda m: errs.append(m.text) if m.type=="error" else None)
        pg.on("dialog", lambda d: asyncio.ensure_future(d.accept()))
        async def wait():
            await pg.wait_for_timeout(250); await pg.wait_for_function("document.querySelector('#overlay-calc').hidden", timeout=90000); await pg.wait_for_timeout(150)
        E="window.__etabli"; R={}; ok={}
        toast = lambda: pg.evaluate("document.querySelector('#toast').hidden ? '' : document.querySelector('#toast').textContent")
        st = lambda: pg.evaluate(f"(()=>{{const s={E}.state;return {{n:s.project.objects.length, size:s.resultBox&&s.resultBox.size.map(v=>+v.toFixed(2)), parts:s.parts.map(p=>p.part), tv:s.project.template&&s.project.template.v, nan:s.project.objects.some(o=>Object.values(o.p).some(v=>!Number.isFinite(v)))}}}})()")
        async def setmodel(label, val):
            inp = pg.locator('#model-form .row-line', has_text=label).first.locator('input'); await inp.fill(str(val)); await inp.press('Enter'); await wait()
        await pg.goto(os.environ.get("ETABLI_URL", "http://localhost:8767/")); await pg.wait_for_timeout(800)
        # --- Support : Ø 0 + pas d'écart → aucun trou → refusé sans NaN
        await pg.evaluate(f"{E}.newFromTemplate('support')"); await wait()
        s0 = await st()
        await setmodel('Ø en plus', 0); await setmodel('Ø du premier', 0)
        R['support_d0'] = [await toast(), await st()]
        ok['support_d0_refuse'] = R['support_d0'][1]['tv']['d0'] == 3 and not R['support_d0'][1]['nan'] and 'impossible' in R['support_d0'][0]
        await setmodel('Taille des chiffres', 0)
        ok['support_ts0_refuse'] = (await st())['tv']['ts'] == 4
        await setmodel('Hauteur du bloc', 0)
        ok['support_H0_refuse'] = (await st())['tv']['H'] == 30
        await setmodel('Hauteur du bloc', 2000); ok['support_H2000'] = (await st())['size'][2] == 2000
        await pg.click('#back-btn'); await pg.wait_for_timeout(500)
        # --- Boîte : paroi trop épaisse → refusé ; couvercle 0 → refusé
        await pg.evaluate(f"{E}.newFromTemplate('boite')"); await wait()
        await setmodel('Épaisseur des parois', 2000); ok['boite_wall_refuse'] = (await st())['tv']['wall'] == 2
        await setmodel('Épaisseur du couvercle', 0); ok['boite_lid0_refuse'] = (await st())['tv']['lidT'] == 2
        await setmodel('Jeu du couvercle', 0); ok['boite_fit0_ok'] = (await st())['tv']['fit'] == 0
        # détacher le modèle puis annuler
        await pg.locator('#model-form button', has_text='Détacher').click(); await wait()
        d = await st(); ok['detacher'] = d['tv'] is None and await pg.locator('#tab-model').is_hidden()
        await pg.click('#undo-btn'); await wait(); ok['detacher_annuler'] = (await st())['tv'] is not None and await pg.locator('#tab-model').is_visible()
        await pg.click('#back-btn'); await pg.wait_for_timeout(500)
        # --- Plaque : texte vide refusé (le champ revient), relief 0 refusé
        await pg.evaluate(f"{E}.newFromTemplate('plaque')"); await wait()
        ta = pg.locator('#model-form textarea'); await ta.fill('   '); await ta.evaluate("e=>e.dispatchEvent(new Event('change'))"); await wait()
        ok['plaque_txt_vide'] = (await st())['tv']['txt'] == 'Prénom'
        await setmodel('Relief des lettres', 0); ok['plaque_relief0_refuse'] = (await st())['tv']['relief'] == 0.75
        # --- Export : 3 couleurs + trous de fixation (forme creuse sur toutes les couleurs)
        await setmodel('Trous de fixation', 4); s = await st(); R['plaque'] = s
        async with pg.expect_download() as dl: await pg.evaluate(f"{E}.exportAs('3mf')")
        f = await (await dl.value).path(); z = zipfile.ZipFile(f); xml = z.read('3D/3dmodel.model').decode()
        R['3mf_objets'] = len(re.findall(r'<object ', xml)); ok['3mf_3couleurs'] = len(s['parts']) == 3 and R['3mf_objets'] >= 3
        async with pg.expect_download() as dl: await pg.evaluate(f"{E}.exportAs('stl')")
        data = open(await (await dl.value).path(),'rb').read()
        n = struct.unpack('<I', data[80:84])[0]; R['stl_tris'] = n
        # volume du STL ≈ somme des volumes des couleurs (elles ne se chevauchent pas)
        vol = 0
        for i in range(n):
            o = 84 + i*50 + 12; v = struct.unpack('<9f', data[o:o+36])
            vol += v[0]*(v[4]*v[8]-v[5]*v[7]) - v[1]*(v[3]*v[8]-v[5]*v[6]) + v[2]*(v[3]*v[7]-v[4]*v[6])
        vol = abs(vol)/6
        vparts = await pg.evaluate(f"(()=>{{let V=0;for(const p of {E}.state.parts){{const t=p.tris;let v=0;for(let i=0;i<t.length;i+=9)v+=t[i]*(t[i+4]*t[i+8]-t[i+5]*t[i+7])-t[i+1]*(t[i+3]*t[i+8]-t[i+5]*t[i+6])+t[i+2]*(t[i+3]*t[i+7]-t[i+4]*t[i+6]);V+=Math.abs(v)/6;}}return V}})()")
        R['stl_vol'] = [round(vol,1), round(vparts,1)]; ok['stl_union_volume'] = abs(vol - vparts) / vparts < 0.01
        await pg.click('#back-btn'); await pg.wait_for_timeout(500)
        # --- Plaque (forme de la mallette) : le cadre et les vagues peuvent revenir à 0
        await pg.click('#new-btn'); await wait(); await pg.evaluate(f"{E}.addShape('plate')"); await wait()  # plaque détachée d'un modèle
        async def setrow(label, val):
            inp = pg.locator('#dims-form .row-line', has_text=label).first.locator('input'); await inp.fill(str(val)); await inp.press('Enter'); await wait()
        await setrow('Largeur du contour', 5); await setrow('Largeur du contour', 0)
        await setrow('Taille des vagues', 6); await setrow('Taille des vagues', 0)
        o = await pg.evaluate(f"(()=>{{const s={E}.state;return s.project.objects.find(o=>o.id===s.selected).p}})()")
        R['plate_p'] = o; ok['plaque_cadre_0'] = o['fw'] == 0 and o['wave'] == 0
        # --- Bords : chanfrein trop grand sur pavé arrondi, cylindre creusé avec bord arrondi
        await pg.click(".tab[data-tab='tools']"); await pg.click("[data-add='box']"); await wait()
        await setrow('Arrondi des angles', 8); await setrow('Bord du dessus', 50); await setrow('Bord du dessous', 50)
        await pg.locator('#dims-form select').first.select_option('fillet'); await wait()
        await pg.click(".tab[data-tab='tools']"); await pg.click("[data-add='hole']"); await wait()
        await setrow('Bord du dessus', 30); await pg.locator('#dims-form select').first.select_option('fillet'); await wait()
        s = await st(); R['bords'] = s; ok['bords_extremes'] = s['size'] is not None and not s['nan']
        print(json.dumps(R, ensure_ascii=False)); print(json.dumps(ok, ensure_ascii=False, indent=0)); print("ERR", errs)
        await b.close(); sys.exit(0 if all(ok.values()) and not errs else 1)
asyncio.run(main())
