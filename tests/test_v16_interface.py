# Tests de la v0.16 : interface plus légère (Chrome, taille téléphone)
# Blocs repliables, aides sur une ligne, Mallette rangée, menu ⋯ de la vue,
# contour de la forme choisie, barre de la forme choisie, défilement par onglet,
# barre de calcul, accueil (projets en haut, carrousel), découpe repliée.
import os; os.makedirs(os.environ.get("ETABLI_OUT", "/tmp/etabli-tests"), exist_ok=True)
import asyncio, json
from playwright.async_api import async_playwright
O = os.environ.get("ETABLI_OUT", "/tmp/etabli-tests")

async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--use-angle=swiftshader", "--enable-unsafe-swiftshader"])
        # PAS de « etabli-folds-all » ici : on teste les blocs repliés comme sur le téléphone
        ctx = await b.new_context(viewport={"width": 412, "height": 915}, device_scale_factor=2, is_mobile=True, has_touch=True, accept_downloads=True, locale="fr-FR")
        pg = await ctx.new_page(); errs = []
        pg.on("pageerror", lambda e: errs.append(str(e))); pg.on("console", lambda m: errs.append(m.text) if m.type == "error" else None)
        async def wait():
            await pg.wait_for_timeout(300); await pg.wait_for_function("document.querySelector('#overlay-calc').hidden", timeout=60000); await pg.wait_for_timeout(250)
        ok = {}; R = {}
        await pg.goto(os.environ.get("ETABLI_URL", "http://localhost:8767/")); await pg.wait_for_timeout(800)

        # 9) Accueil sans projet : modèles avant « Mes projets », carrousel horizontal
        order = await pg.evaluate("[getComputedStyle(document.querySelector('#tpl-block')).order, getComputedStyle(document.querySelector('#proj-block')).order]")
        ok['accueil_vide_modeles_dabord'] = int(order[0]) < int(order[1])
        ok['carrousel'] = await pg.evaluate("(()=>{const t=document.querySelector('.templates'); return getComputedStyle(t).display==='flex' && t.scrollWidth>t.clientWidth})()")

        await pg.click('#new-btn'); await wait()
        # 1) Onglet Cotes d'un pavé : la plupart des blocs repliés, bien plus court qu'avant (3 600 px)
        await pg.click(".tab[data-tab='dims']"); await pg.wait_for_timeout(200)
        R['blocs'] = await pg.evaluate("[...document.querySelectorAll('#dims-form > .section.foldable')].map(s=>[s.querySelector('h4').firstChild.textContent, !s.classList.contains('folded')])")
        opened = dict(R['blocs'])
        ok['dimensions_ouvert'] = opened.get('Dimensions') is True and opened.get('Position') is True
        ok['rotation_replie'] = opened.get('Rotation') is False and opened.get('Répétition') is False and opened.get('Symétrie (miroir)') is False
        ok['couleur_repliee'] = opened.get('Couleur') is False
        ok['remplissage_titre'] = 'Remplissage' in opened and 'Suivre la surface' in opened
        R['hauteur_cotes'] = await pg.evaluate("document.querySelector('.panels').scrollHeight")
        ok['cotes_plus_court'] = R['hauteur_cotes'] < 2000
        # ouvrir un bloc, le choix est retenu au prochain affichage
        await pg.locator("#dims-form h4", has_text="Rotation").click(); await pg.wait_for_timeout(200)
        ok['rotation_ouverte'] = await pg.locator("#dims-form .row-line", has_text="Autour de Z").is_visible()
        await pg.evaluate("window.__etabli.select(null)"); await pg.wait_for_timeout(100)
        await pg.evaluate("window.__etabli.select(window.__etabli.state.project.objects[0].id)"); await pg.wait_for_timeout(200)
        await pg.click(".tab[data-tab='dims']"); await pg.wait_for_timeout(200)
        ok['choix_retenu'] = await pg.locator("#dims-form .row-line", has_text="Autour de Z").is_visible()
        # le « ? » d'un titre ouvre l'aide sans replier le bloc
        await pg.locator("#dims-form h4", has_text="Rotation").locator(".help-btn").click(); await pg.wait_for_timeout(150)
        ok['aide_titre_sans_replier'] = await pg.locator("#help-pop").is_visible() and await pg.locator("#dims-form .row-line", has_text="Autour de Z").is_visible()
        await pg.locator("#help-pop .help-close").click()
        # petit point orange : rotation en service
        inp = pg.locator('#dims-form .row-line', has_text='Autour de Z').first.locator('input'); await inp.fill('30'); await inp.press('Enter'); await wait()
        ok['point_rotation'] = await pg.locator("#dims-form h4.active-dot", has_text="Rotation").count() == 1
        ok['pas_de_point_repetition'] = await pg.locator("#dims-form h4.active-dot", has_text="Répétition").count() == 0
        await pg.locator("#dims-form h4", has_text="Rotation").click()  # on referme

        # 2) Aides sur une ligne, toucher pour tout lire
        await pg.locator("#dims-form h4", has_text="Remplissage").click(); await pg.wait_for_timeout(150)
        hint = pg.locator("#dims-form .section", has_text="Remplissage").locator(".hint.small").first
        h1 = (await hint.bounding_box())['height']
        await hint.click(); await pg.wait_for_timeout(100)
        h2 = (await hint.bounding_box())['height']
        R['aide_hauteurs'] = [h1, h2]
        ok['aide_une_ligne_puis_tout'] = h1 < 26 and h2 > 2 * h1

        # 3) Mallette : 3 familles, icônes dessinées, aucune pastille « ? »
        await pg.click(".tab[data-tab='tools']"); await pg.wait_for_timeout(150)
        ok['familles'] = await pg.locator("#panel-tools > h3", has_text="Pour creuser").count() == 1 and await pg.locator("#panel-tools > h3", has_text="Avancé").count() == 1
        ok['icones_svg'] = await pg.locator(".toolbox [data-add] svg").count() == await pg.locator(".toolbox [data-add]").count()
        ok['pas_de_pastille'] = await pg.locator(".toolbox .help-btn").count() == 0
        ok['jeu_replie'] = await pg.evaluate("document.querySelector('#jeu-section').classList.contains('folded')")

        # 4) Vue : 4 boutons ronds, le reste dans le menu ⋯ (avec un point quand un outil est en marche)
        ok['quatre_ronds'] = await pg.locator(".view-tools .view-btn:visible").count() == 4
        ok['menu_cache'] = not await pg.locator("#view-menu").is_visible()
        await pg.click('#more-btn'); await pg.wait_for_timeout(200)
        ok['menu_ouvert'] = await pg.locator("#view-menu").is_visible() and "Transparence" in await pg.locator("#view-menu").inner_text()
        await pg.screenshot(path=f"{O}/v16_menu.png")
        await pg.click('#xray-btn'); await pg.wait_for_timeout(200)
        ok['menu_ferme_apres_choix'] = not await pg.locator("#view-menu").is_visible()
        ok['xray_marche'] = await pg.evaluate("window.__etabli.viewer.xray===true")
        ok['point_sur_menu'] = await pg.evaluate("document.querySelector('#more-btn').classList.contains('has-on')")
        await pg.click('#more-btn'); await pg.click('#xray-btn'); await pg.wait_for_timeout(200)
        ok['point_parti'] = not await pg.evaluate("document.querySelector('#more-btn').classList.contains('has-on')")
        # toucher ailleurs ferme le menu
        await pg.click('#more-btn'); await pg.locator("#overlay-dims").dispatch_event('pointerdown'); await pg.mouse.click(100, 400); await pg.wait_for_timeout(150)
        ok['menu_ferme_ailleurs'] = not await pg.locator("#view-menu").is_visible()

        # 5) Contour de la forme choisie
        await pg.evaluate("window.__etabli.select(window.__etabli.state.project.objects[0].id)"); await pg.wait_for_timeout(200)
        R['aretes'] = await pg.evaluate("window.__etabli.viewer.edgeCount")
        ok['contour_pave_12_aretes'] = R['aretes'] == 24  # 12 arêtes = 24 points
        await pg.screenshot(path=f"{O}/v16_selection.png")

        # 6) Barre de la forme choisie : nom, ajouter / creuser, dupliquer, supprimer
        ok['barre_visible'] = await pg.locator("#sel-bar").is_visible()
        ok['barre_nom'] = "Pavé" in await pg.locator("#sel-label").inner_text()
        await pg.click('#sel-sub'); await wait()
        ok['barre_creuser'] = await pg.evaluate("window.__etabli.state.project.objects[0].mode") == 'sub'
        await pg.click('#sel-add'); await wait()
        ok['barre_ajouter'] = await pg.evaluate("window.__etabli.state.project.objects[0].mode") == 'add'
        await pg.click('#sel-dup'); await wait()
        ok['barre_dupliquer'] = await pg.evaluate("window.__etabli.state.project.objects.length") == 2
        await pg.click('#quick-del'); await wait()
        ok['barre_supprimer'] = await pg.evaluate("window.__etabli.state.project.objects.length") == 1
        await pg.evaluate("window.__etabli.select(window.__etabli.state.project.objects[0].id)"); await pg.wait_for_timeout(150)
        await pg.click(".tab[data-tab='tools']")
        await pg.click('#sel-name'); await pg.wait_for_timeout(150)
        ok['barre_vers_cotes'] = await pg.evaluate("document.querySelector('.tab.active').dataset.tab") == 'dims'
        await pg.click('#measure-btn'); await pg.wait_for_timeout(150)
        ok['barre_cachee_en_mesure'] = not await pg.locator("#sel-bar").is_visible()
        await pg.click('#measure-btn'); await pg.wait_for_timeout(150)
        await pg.evaluate("window.__etabli.select(null)"); await pg.wait_for_timeout(150)
        ok['barre_cachee_sans_forme'] = not await pg.locator("#sel-bar").is_visible()

        # 7) Défilement gardé par onglet
        await pg.click(".tab[data-tab='tools']"); await pg.evaluate("document.querySelector('.panels').scrollTop=300"); await pg.wait_for_timeout(50)
        await pg.click(".tab[data-tab='export']"); await pg.wait_for_timeout(50)
        ok['export_en_haut'] = await pg.evaluate("document.querySelector('.panels').scrollTop") == 0
        await pg.click(".tab[data-tab='tools']"); await pg.wait_for_timeout(50)
        R['scroll_mallette'] = await pg.evaluate("document.querySelector('.panels').scrollTop")
        ok['mallette_retrouvee'] = abs(R['scroll_mallette'] - 300) < 2

        # 8) Calcul : une fine barre (3 px) en haut de la vue
        R['calc'] = await pg.evaluate("(()=>{const e=document.querySelector('#overlay-calc'); e.hidden=false; const r=e.getBoundingClientRect(); e.hidden=true; return [r.height, r.width]})()")
        ok['barre_de_calcul'] = R['calc'][0] <= 4 and R['calc'][1] > 300

        # 10) Export : découpe repliée, ouverte d'elle-même si la pièce dépasse du plateau
        await pg.click(".tab[data-tab='export']"); await pg.wait_for_timeout(100)
        ok['decoupe_repliee'] = not await pg.locator('#cut-stl').is_visible()
        await pg.evaluate("window.__etabli.change(p=>{p.objects[0].p.L=400})"); await wait()
        await pg.click(".tab[data-tab='tools']"); await pg.click(".tab[data-tab='export']"); await pg.wait_for_timeout(100)
        ok['decoupe_ouverte_si_trop_grand'] = await pg.locator('#cut-stl').is_visible()

        # 9) Accueil avec un projet : « Mes projets » remonte au-dessus des modèles
        await pg.evaluate("window.__etabli.state.project && 0"); await pg.click('#back-btn'); await pg.wait_for_timeout(800)
        order = await pg.evaluate("[getComputedStyle(document.querySelector('#tpl-block')).order, getComputedStyle(document.querySelector('#proj-block')).order]")
        ok['projets_en_haut'] = int(order[1]) < int(order[0]) and await pg.locator('#project-list li').count() >= 1
        await pg.screenshot(path=f"{O}/v16_accueil.png")

        ok['pas_d_erreur'] = errs == []
        R['errs'] = errs
        print(json.dumps({"ok": ok, "R": R, "tous_ok": all(ok.values())}, ensure_ascii=False, indent=1))
        print("ERR", [k for k, v in ok.items() if not v])
        await b.close()
asyncio.run(main())
