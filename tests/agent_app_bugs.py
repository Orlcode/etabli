import os; os.makedirs(os.environ.get("ETABLI_OUT", "/tmp/etabli-tests"), exist_ok=True)
# Agent : reproduction des bugs de l'appli (anciens projets, répétition, formules, cotes nommées, glisser)
import asyncio, json, sys
from playwright.async_api import async_playwright
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--use-angle=swiftshader","--enable-unsafe-swiftshader"])
        ctx = await b.new_context(viewport={"width":412,"height":915}, device_scale_factor=2.6, is_mobile=True, has_touch=True, locale="fr-FR")
        await ctx.add_init_script("try{localStorage.setItem('etabli-folds-all','1')}catch(e){}")  # v0.16 : blocs repliables tous ouverts pour les tests
        pg = await ctx.new_page(); errs=[]
        pg.on("pageerror", lambda e: errs.append(str(e))); pg.on("console", lambda m: errs.append(m.text) if m.type=="error" else None)
        pg.on("dialog", lambda d: asyncio.ensure_future(d.accept()))
        async def wait():
            await pg.wait_for_timeout(250); await pg.wait_for_function("document.querySelector('#overlay-calc').hidden", timeout=60000); await pg.wait_for_timeout(150)
        E = "window.__etabli"
        sel = lambda: pg.evaluate(f"(()=>{{const s={E}.state;const o=s.project.objects.find(o=>o.id===s.selected);return o&&JSON.parse(JSON.stringify(o))}})()")
        objs = lambda: pg.evaluate(f"JSON.parse(JSON.stringify({E}.state.project.objects))")
        async def setrow(label, val):
            inp = pg.locator('#dims-form .row-line', has_text=label).first.locator('input'); await inp.fill(str(val)); await inp.press('Enter'); await wait()
        R={}; ok={}
        await pg.goto(os.environ.get("ETABLI_URL", "http://localhost:8767/")); await pg.wait_for_timeout(800)

        # --- 1) Ancien projet (v0.2 : Z = dessous, pas de f, pas de part, pas de c/cb) ---
        await pg.evaluate("""async()=>{const db=await import('./storage.js');
          await db.saveProject({id:'old-v2',version:2,name:'Vieux v0.2',created:1,updated:1,jeu:0.2,objects:[
            {id:'a',type:'box',name:'Pavé 1',mode:'add',p:{L:40,l:20,H:10,r:0},pos:[0,0,0],rot:[0,0,0],useJeu:true},
            {id:'b',type:'cyl',name:'Trou 1',mode:'sub',p:{D:5,H:10,Di:0},pos:[5,0,0],rot:[0,0,0],useJeu:true},
            {id:'c',type:'cone',name:'Cône 1',mode:'add',p:{D1:10,D2:0,H:8},pos:[-12,0,10]}]});}""")
        await pg.reload(); await pg.wait_for_timeout(800)
        await pg.locator('#project-list li', has_text='Vieux v0.2').locator('.meta').click(); await wait()
        await pg.evaluate(f"{E}.select('a', true)"); await pg.wait_for_timeout(200)
        vals = await pg.locator('#dims-form .row-line input').evaluate_all("l=>l.map(i=>i.value)")
        R['1_old_box_vals'] = vals; ok['1_pas_de_NaN'] = not any('NaN' in v for v in vals)
        # bouton + sur « Bord du dessus »
        await pg.locator('#dims-form .row-line', has_text='Bord du dessus').first.locator('button', has_text='+').click(); await wait()
        R['1_plus_c'] = (await sel())['p'].get('c'); ok['1_plus_bord'] = R['1_plus_c'] == 1
        # cône sans rot : onglet Cotes ne doit pas planter
        try:
            await pg.evaluate(f"{E}.select('c', true)"); await pg.wait_for_timeout(200)
            ok['1_cone_sans_rot'] = await pg.locator('#dims-form .row-line', has_text='Autour de Z').count() == 1
        except Exception as e:
            ok['1_cone_sans_rot'] = False; R['1_err'] = str(e)[:120]
        await pg.click('#back-btn'); await pg.wait_for_timeout(600)

        # --- 2) Répétition : glisser en attrapant une COPIE ---
        await pg.click('#new-btn'); await wait()
        await setrow('Longueur (X)', 10); await setrow('Largeur (Y)', 10)
        await pg.locator('#dims-form select').last.select_option('grid'); await wait()
        await setrow('Écart en X', 30)
        await pg.evaluate(f"(()=>{{const v={E}.viewer; v.target=[30,0,5]; v.theta=-Math.PI/2; v.phi=1.5; v.dist=160; v.requestRender();}})()"); await pg.wait_for_timeout(200)
        bx = await pg.locator('#view').bounding_box(); cx, cy = bx['x']+bx['width']/2, bx['y']+bx['height']/2
        # la copie du milieu (X=30) est au centre de l'écran
        R['2_pick'] = await pg.evaluate(f"({E}.select(null), {E}.pickAt({cx},{cy}), {E}.state.selected!==null)")
        R['2_drag_copie'] = await pg.evaluate(f"{E}.dragStart({cx},{cy})")
        ok['2_glisser_copie'] = R['2_drag_copie'] is True
        if R['2_drag_copie']:
            for k in range(1,6): await pg.evaluate(f"{E}.dragMove({cx},{cy-k*10})")
            await pg.evaluate(f"{E}.dragEnd()"); await wait()
            R['2_pos_apres'] = (await sel())['pos']

        # --- 3) Dupliquer une forme dont X est une formule ---
        await pg.click(".tab[data-tab='tools']")
        await pg.locator('#vars-box button', has_text='Ajouter').click(); await wait()
        await pg.evaluate(f"{E}.select({E}.state.project.objects[0].id, true)"); await pg.wait_for_timeout(200)
        await pg.locator('#dims-form select').last.select_option('none'); await wait()
        await setrow('X (centre)', '=cote1')
        await pg.locator('#dims-form button', has_text='Dupliquer').click(); await wait()
        o = await objs(); R['3_x'] = [x['pos'][0] for x in o]
        ok['3_copie_decalee'] = len(o) == 2 and o[1]['pos'][0] != o[0]['pos'][0]

        # --- 4) Formule qui donne une cote négative / nulle ---
        await pg.evaluate(f"{E}.select({E}.state.project.objects[0].id, true)"); await pg.wait_for_timeout(200)
        await setrow('Longueur (X)', '=cote1-30')
        R['4_L'] = (await sel())['p']['L']; ok['4_formule_negative_refusee'] = R['4_L'] > 0

        # --- 5) Renommer une cote utilisée par une formule ---
        await pg.click(".tab[data-tab='tools']")
        nm = pg.locator('#vars-box .var-name').first; await nm.fill('ecart'); await nm.press('Enter'); await wait()
        R['5_ex'] = (await objs())[0].get('ex'); R['5_toast'] = await pg.text_content('#toast')
        vv = pg.locator('#vars-box .row-line input').nth(1); await vv.fill('20'); await vv.press('Enter'); await wait()
        R['5_x_apres'] = (await objs())[0]['pos'][0]; ok['5_renommer_suit'] = R['5_x_apres'] == 20

        # --- 6) Supprimer une cote utilisée ---
        await pg.evaluate(f"{E}.state.undo.length")
        await pg.locator('#vars-box button[aria-label=Supprimer]').first.click(); await wait()
        o = await objs(); R['6_ex'] = o[0].get('ex'); R['6_x'] = o[0]['pos'][0]
        # une autre modification ne doit plus afficher d'erreur de formule
        await pg.evaluate(f"{E}.select({E}.state.project.objects[1].id, true)"); await pg.wait_for_timeout(100)
        await pg.evaluate("document.querySelector('#toast').hidden=true")
        await setrow('Hauteur (Z)', 12)
        t = await pg.evaluate("document.querySelector('#toast').hidden ? '' : document.querySelector('#toast').textContent")
        R['6_toast'] = t; ok['6_supprimer_cote'] = 'Formule' not in t and R['6_x'] == 20
        # annuler : la cote revient avec sa formule
        await pg.click('#undo-btn'); await wait(); await pg.click('#undo-btn'); await wait()
        R['6_undo_vars'] = await pg.evaluate(f"{E}.state.project.vars"); ok['6_undo'] = bool(R['6_undo_vars'])

        # --- 7) Appui court sur la forme choisie (petit tremblement) : elle ne doit pas bouger ---
        await pg.evaluate(f"{E}.select({E}.state.project.objects[0].id, true)"); await pg.wait_for_timeout(200)
        await pg.evaluate(f"(()=>{{const v={E}.viewer; const o={E}.state.project.objects[0]; v.target=[o.pos[0],o.pos[1],5]; v.theta=-Math.PI/2; v.phi=1.2; v.dist=120; v.requestRender();}})()"); await pg.wait_for_timeout(200)
        before = (await sel())['pos']; nundo = await pg.evaluate(f"{E}.state.undo.length")
        cdp = await ctx.new_cdp_session(pg)
        async def touch(typ, pts):
            await cdp.send('Input.dispatchTouchEvent', {'type': typ, 'touchPoints': [{'x': x, 'y': y, 'id': i} for i,(x,y) in enumerate(pts)]})
        await touch('touchStart', [(cx, cy)]); await touch('touchMove', [(cx+4, cy+3)]); await touch('touchMove', [(cx+6, cy+4)]); await touch('touchEnd', [])
        await wait()
        after = (await sel() or {}).get('pos'); R['7_tap'] = [before, after]
        ok['7_appui_ne_bouge_pas'] = before == after and await pg.evaluate(f"{E}.state.undo.length") == nundo
        # --- 8) Pincement qui commence sur la forme choisie : la forme ne doit pas bouger ---
        await pg.evaluate(f"{E}.select({E}.state.project.objects[0].id)")
        before = (await sel())['pos']; d0 = await pg.evaluate(f"{E}.viewer.dist")
        await touch('touchStart', [(cx, cy)]); await touch('touchMove', [(cx+12, cy)])
        await touch('touchStart', [(cx+12, cy), (cx+80, cy)])
        for k in range(1,6): await touch('touchMove', [(cx+12-k*10, cy), (cx+80+k*10, cy)])
        await touch('touchEnd', []); await wait()
        after = (await sel())['pos']; d1 = await pg.evaluate(f"{E}.viewer.dist")
        R['8_pinch'] = [before, after, d0, d1]
        ok['8_pincement'] = before == after and d1 < d0
        # --- 9) Vraie glissade au doigt : la forme bouge et Annuler la remet ---
        await touch('touchStart', [(cx, cy)])
        for k in range(1,8): await touch('touchMove', [(cx+k*6, cy)])
        await touch('touchEnd', []); await wait()
        moved = (await sel())['pos']; R['9_drag'] = moved
        await pg.click('#undo-btn'); await wait()
        ok['9_glisser_puis_annuler'] = moved[0] != after[0] and (await sel())['pos'] == after
        # --- 10) Rotation de la vue en touchant à côté ---
        th0 = await pg.evaluate(f"{E}.viewer.theta")
        await touch('touchStart', [(cx, bx['y']+30)]); 
        for k in range(1,6): await touch('touchMove', [(cx+k*10, bx['y']+30)])
        await touch('touchEnd', []); await pg.wait_for_timeout(200)
        ok['10_rotation_vue'] = await pg.evaluate(f"{E}.viewer.theta") != th0

        print(json.dumps(R, ensure_ascii=False))
        print(json.dumps(ok, ensure_ascii=False, indent=0))
        print("ERR", errs)
        await b.close()
        sys.exit(0 if all(ok.values()) and not errs else 1)
asyncio.run(main())
