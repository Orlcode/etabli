# v0.16.2 : glisser au doigt une forme d'un MODÈLE (ex. le cadre de la plaque prénom)
# → l'appli propose de détacher le modèle ; oui = la forme reste choisie et se déplace ensuite.
# Un simple appui ne demande rien. ↶ remet le modèle.
import os; os.makedirs(os.environ.get("ETABLI_OUT", "/tmp/etabli-tests"), exist_ok=True)
import asyncio, json
from playwright.async_api import async_playwright

async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--use-angle=swiftshader", "--enable-unsafe-swiftshader"])
        ctx = await b.new_context(viewport={"width": 412, "height": 915}, device_scale_factor=2, is_mobile=True, has_touch=True, locale="fr-FR")
        await ctx.add_init_script("try{localStorage.setItem('etabli-folds-all','1')}catch(e){}")  # v0.16 : blocs repliables tous ouverts pour les tests
        pg = await ctx.new_page(); cdp = await ctx.new_cdp_session(pg); errs = []
        pg.on("pageerror", lambda e: errs.append(str(e))); pg.on("console", lambda m: errs.append(m.text) if m.type == "error" else None)
        dialogs = []
        answer = {'v': False}
        async def on_dialog(d):
            dialogs.append(d.message)
            await (d.accept() if answer['v'] else d.dismiss())
        pg.on("dialog", lambda d: asyncio.ensure_future(on_dialog(d)))
        async def wait():
            await pg.wait_for_timeout(300); await pg.wait_for_function("document.querySelector('#overlay-calc').hidden", timeout=60000); await pg.wait_for_timeout(250)
        async def touch(t, x, y):
            await cdp.send('Input.dispatchTouchEvent', {'type': t, 'touchPoints': [] if t == 'touchEnd' else [{'x': x, 'y': y, 'id': 1}]})
        async def tap(c):
            await touch('touchStart', *c); await pg.wait_for_timeout(60); await touch('touchEnd', *c); await pg.wait_for_timeout(400)
        async def swipe(c, dx=70):
            await touch('touchStart', *c); await pg.wait_for_timeout(150)
            for i in range(1, 15): await touch('touchMove', c[0] + dx * i / 14, c[1]); await pg.wait_for_timeout(30)
            await touch('touchEnd', c[0] + dx, c[1]); await pg.wait_for_timeout(500); await wait()
        CENTER = "(()=>{const e=window.__etabli; const o=e.state.project.objects.find(o=>o.name==='Fond'); const s=e.viewer.toScreen([o.pos[0]+30,o.pos[1],o.pos[2]+1]); const r=document.querySelector('#view').getBoundingClientRect(); return [r.left+s.x,r.top+s.y]})()"
        sel = "(()=>{const e=window.__etabli; const o=e.state.project.objects.find(o=>o.id===e.state.selected); return o?[o.name,!!o.tpl,o.pos]:null})()"
        ok = {}; R = {}
        await pg.goto(os.environ.get("ETABLI_URL", "http://localhost:8767/")); await pg.wait_for_timeout(800)
        await pg.click("[data-template='plaque']"); await wait()
        c = await pg.evaluate(CENTER)
        await tap(c); R['choisie'] = await pg.evaluate(sel)
        ok['appui_choisit_forme_modele'] = R['choisie'] is not None and R['choisie'][1]
        ok['appui_ne_demande_rien'] = dialogs == []
        # glisser + refuser : rien ne change
        answer['v'] = False
        await swipe(c)
        ok['question_posee'] = len(dialogs) == 1 and 'Détacher le modèle' in dialogs[0]
        ok['refus_garde_modele'] = await pg.evaluate("!!window.__etabli.state.project.template")
        # glisser + accepter : modèle détaché, même forme choisie
        answer['v'] = True
        await swipe(c)
        R['apres'] = await pg.evaluate(sel)
        ok['detache'] = not await pg.evaluate("!!window.__etabli.state.project.template")
        ok['meme_forme_choisie'] = R['apres'] is not None and R['apres'][0] == R['choisie'][0] and not R['apres'][1]
        p0 = R['apres'][2] if R['apres'] else None
        # maintenant le glisser déplace la forme
        c = await pg.evaluate(CENTER)
        await swipe(c)
        R['deplacee'] = await pg.evaluate(sel)
        ok['glisser_deplace'] = R['deplacee'] is not None and p0 is not None and R['deplacee'][2][0] != p0[0]
        ok['une_seule_question_en_plus'] = len(dialogs) == 2
        # ↶ deux fois : le déplacement puis le détachement sont annulés
        await pg.click('#undo-btn'); await wait(); await pg.click('#undo-btn'); await wait()
        ok['annuler_remet_modele'] = await pg.evaluate("!!window.__etabli.state.project.template")
        ok['pas_d_erreur'] = errs == []
        R['dialogs'] = dialogs; R['errs'] = errs
        print(json.dumps({"ok": ok, "R": R, "tous_ok": all(ok.values())}, ensure_ascii=False, indent=1))
        print("ERR", [k for k, v in ok.items() if not v])
        await b.close()
asyncio.run(main())
