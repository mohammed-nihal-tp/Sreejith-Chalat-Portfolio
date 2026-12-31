/* Always start on the hero: no browser scroll restore, no leftover #hash after refresh */
if ('scrollRestoration' in history) history.scrollRestoration = 'manual';
const toHero = () => window.scrollTo({ top: 0, left: 0, behavior: 'instant' });
toHero();
if (location.hash) history.replaceState(null, '', location.pathname + location.search);
window.addEventListener('pageshow', (e) => { if (e.persisted) toHero(); });
window.addEventListener('pagehide', toHero);

document.addEventListener('DOMContentLoaded', () => {
    /* Hide broken images (replaces inline onerror, which a strict CSP blocks) */
    document.querySelectorAll('img').forEach((img) => {
        const hide = () => { img.style.opacity = '0'; };
        img.addEventListener('error', hide);
        if (img.complete && img.naturalWidth === 0) hide();
    });

    /* ==========================================
       0. NAME-REVEAL LOADER: OUTLINE -> FILL -> IRIS -> HERO
    ========================================== */
    const body = document.body;
    const loader = document.getElementById('cinema-loader');
    const ring = document.getElementById('iris-ring');
    const loaderPercent = document.getElementById('loader-percent');
    const skipBtn = document.getElementById('skip-loader');
    const typed = document.getElementById('name-typed');
    const cursor = document.getElementById('type-cursor');
    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    const INTRO_MS = 3000;
    const IRIS_MS = 1100;
    const easeInOut = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
    let phase = 'intro';

    const typeSecondLine = () => {
        if (!typed || reduceMotion) return;
        const final = typed.dataset.text || typed.textContent;
        const glyphs = 'ABCDEFGHJKLMNPRSTVXZ#/%';
        const rand = () => glyphs[Math.floor(Math.random() * glyphs.length)];
        let revealed = 0;
        let frame = 0;
        cursor.classList.add('on');
        setTimeout(() => {
            const timer = setInterval(() => {
                frame++;
                if (frame % 3 === 0) revealed++;
                if (revealed >= final.length) {
                    clearInterval(timer);
                    typed.textContent = final;
                    setTimeout(() => cursor.classList.remove('on'), 1000);
                    return;
                }
                typed.textContent = final.slice(0, revealed) + rand();
            }, 45);
        }, 650);
    };

    const finish = () => {
        phase = 'done';
        loader.style.display = 'none';
        if (ring) ring.style.display = 'none';
        body.classList.remove('is-loading');
    };

    const startIris = () => {
        if (phase !== 'intro') return;
        phase = 'iris';
        loader.classList.add('is-opening');
        body.classList.add('hero-ready');
        typeSecondLine();
        if (ring) ring.classList.add('on');

        const maxR = Math.hypot(window.innerWidth, window.innerHeight) / 2 + 40;
        const t0 = performance.now();
        const step = (now) => {
            const t = Math.min((now - t0) / IRIS_MS, 1);
            const r = easeInOut(t) * maxR;
            loader.style.setProperty('--iris', r.toFixed(1));
            if (ring) {
                ring.style.width = ring.style.height = `${(r * 2).toFixed(1)}px`;
                ring.style.opacity = String(1 - t * t);
            }
            if (t < 1) requestAnimationFrame(step);
            else finish();
        };
        requestAnimationFrame(step);
    };

    if (loader) {
        if (reduceMotion) {
            body.classList.add('hero-ready');
            finish();
        } else {
            if (typed) typed.textContent = '';
            const start = performance.now();
            const tick = (now) => {
                if (phase !== 'intro') return;
                const pct = Math.min(Math.floor(((now - start) / INTRO_MS) * 100), 100);
                if (loaderPercent) loaderPercent.textContent = `${pct}%`;
                if (pct < 100) requestAnimationFrame(tick);
            };
            requestAnimationFrame(tick);
            setTimeout(startIris, INTRO_MS);

            if (skipBtn) skipBtn.addEventListener('click', startIris);
            window.addEventListener('keydown', (e) => {
                if (phase === 'intro' && (e.key === 'Escape' || e.key === 'Enter')) startIris();
            });
        }
    }

    /* ==========================================
       1. CAMERA REVEAL (SCROLL) - real 3D cine camera (Three.js)
          lens -> turns around -> screen opens -> zoom in -> section
          Smooth: scroll is damped in a rAF loop (runs at display refresh rate).
    ========================================== */
    const reveal = document.getElementById('reveal');
    const crCanvas = document.getElementById('cr-canvas');

    const initCameraReveal = () => {
        const T = window.THREE;
        const stage = reveal.querySelector('.cr-stage');
        const finalEl = reveal.querySelector('.cr-final');
        const finalInner = reveal.querySelector('.cr-final-inner');
        const clamp01 = (v) => Math.min(1, Math.max(0, v));
        const seg = (p, a, b) => clamp01((p - a) / (b - a));
        const easeOut = (t) => 1 - Math.pow(1 - t, 3);
        const lerp = (a, b, t) => a + (b - a) * t;
        const crStart = performance.now();

        /* ---------- renderer, scene, camera ---------- */
        const renderer = new T.WebGLRenderer({ canvas: crCanvas, alpha: true, antialias: true, powerPreference: 'high-performance' });
        renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.75));
        renderer.setClearColor(0x000000, 0);
        renderer.outputEncoding = T.sRGBEncoding;
        renderer.toneMapping = T.ACESFilmicToneMapping;
        renderer.toneMappingExposure = 1.1;
        const maxAniso = renderer.capabilities.getMaxAnisotropy();

        const scene = new T.Scene();
        const cam = new T.PerspectiveCamera(32, 1, 0.1, 100);

        // Studio reflections: a tiny procedural "softbox room" so metal and glass have something to mirror
        try {
            const pm = new T.PMREMGenerator(renderer);
            const envScene = new T.Scene();
            envScene.add(new T.Mesh(new T.BoxGeometry(40, 40, 40), new T.MeshBasicMaterial({ color: 0x0b0b0f, side: T.BackSide })));
            const soft = (w, h, x, y, z, hex, k) => {
                const mat = new T.MeshBasicMaterial({ color: new T.Color(hex).multiplyScalar(k), side: T.DoubleSide });
                const m = new T.Mesh(new T.PlaneGeometry(w, h), mat);
                m.position.set(x, y, z);
                m.lookAt(0, 0, 0);
                envScene.add(m);
            };
            soft(12, 7, -10, 10, 10, 0xffffff, 6);   // key softbox
            soft(18, 2, 0, 15, 0, 0xfff1d6, 5);      // top strip
            soft(3, 14, 15, 2, -8, 0x9db8ff, 5);     // cool rim
            soft(8, 3, 0, -10, 12, 0xe2a84b, 3);     // amber floor bounce
            scene.environment = pm.fromScene(envScene, 0.03).texture;
            pm.dispose();
        } catch (err) { /* lights below still work */ }

        const key = new T.DirectionalLight(0xfff0d8, 1.7);
        key.position.set(-6, 8, 10);
        const rim = new T.DirectionalLight(0x8aa4ff, 1.4);
        rim.position.set(9, 3, -9);
        scene.add(key, rim, new T.HemisphereLight(0x8a8fa8, 0x0a0a0c, 0.35));

        /* ---------- helpers ---------- */
        const makeCanvas = (w, h) => {
            const c = document.createElement('canvas');
            c.width = w;
            c.height = h;
            return c;
        };
        const canvasTex = (c) => {
            const t = new T.CanvasTexture(c);
            t.encoding = T.sRGBEncoding;
            t.anisotropy = maxAniso;
            return t;
        };
        const rrShape = (w, h, r) => {
            const s = new T.Shape();
            const x = -w / 2;
            const y = -h / 2;
            s.moveTo(x + r, y);
            s.lineTo(x + w - r, y);
            s.absarc(x + w - r, y + r, r, -Math.PI / 2, 0, false);
            s.lineTo(x + w, y + h - r);
            s.absarc(x + w - r, y + h - r, r, 0, Math.PI / 2, false);
            s.lineTo(x + r, y + h);
            s.absarc(x + r, y + h - r, r, Math.PI / 2, Math.PI, false);
            s.lineTo(x, y + r);
            s.absarc(x + r, y + r, r, Math.PI, Math.PI * 1.5, false);
            return s;
        };
        const roundedBox = (w, h, d, r, bev) => {
            const g = new T.ExtrudeGeometry(rrShape(w - 2 * bev, h - 2 * bev, Math.max(0.001, r - bev)), {
                depth: d - 2 * bev,
                bevelEnabled: true,
                bevelThickness: bev,
                bevelSize: bev,
                bevelSegments: 3,
                curveSegments: 8
            });
            g.translate(0, 0, -(d - 2 * bev) / 2);
            return g;
        };
        const frameGeo = (ow, oh, iw, ih, r, depth) => {
            const s = rrShape(ow, oh, r);
            s.holes.push(rrShape(iw, ih, r * 0.6));
            const g = new T.ExtrudeGeometry(s, { depth, bevelEnabled: false, curveSegments: 8 });
            g.translate(0, 0, -depth / 2);
            return g;
        };

        /* ---------- textures drawn in code ---------- */
        const scaleTex = (labels, bg, fg) => {
            const c = makeCanvas(2048, 256);
            const g = c.getContext('2d');
            g.fillStyle = bg;
            g.fillRect(0, 0, 2048, 256);
            g.fillStyle = '#26262c';
            for (let x = 0; x < 2048; x += 8) {
                g.fillRect(x, 0, 3, 34);
                g.fillRect(x, 222, 3, 34);
            }
            g.fillStyle = fg;
            for (let i = 0; i <= 120; i++) {
                const x = (i / 120) * 2048;
                const major = i % 10 === 0;
                g.fillRect(x - 2, major ? 56 : 96, major ? 5 : 3, major ? 80 : 44);
            }
            g.font = 'bold 50px "JetBrains Mono", monospace';
            g.textAlign = 'center';
            labels.forEach((l, i) => g.fillText(l, ((i + 0.5) / labels.length) * 2048, 215));
            return canvasTex(c);
        };
        const glassTex = (() => {
            const c = makeCanvas(512, 512);
            const g = c.getContext('2d');
            const gr = g.createRadialGradient(256, 256, 8, 256, 256, 256);
            gr.addColorStop(0, '#04040c');
            gr.addColorStop(0.35, '#15123c');
            gr.addColorStop(0.6, '#2b1560');
            gr.addColorStop(0.84, '#0a0a1c');
            gr.addColorStop(1, '#000');
            g.fillStyle = gr;
            g.fillRect(0, 0, 512, 512);
            g.strokeStyle = 'rgba(160,140,255,0.2)';
            g.lineWidth = 3;
            [60, 110, 160, 210].forEach((r) => {
                g.beginPath();
                g.arc(256, 256, r, 0, Math.PI * 2);
                g.stroke();
            });
            const fl = g.createRadialGradient(330, 332, 2, 330, 332, 70);
            fl.addColorStop(0, 'rgba(226,168,75,0.65)');
            fl.addColorStop(1, 'rgba(226,168,75,0)');
            g.fillStyle = fl;
            g.fillRect(0, 0, 512, 512);
            const sp = g.createRadialGradient(170, 160, 1, 170, 160, 34);
            sp.addColorStop(0, 'rgba(255,255,255,0.85)');
            sp.addColorStop(1, 'rgba(255,255,255,0)');
            g.fillStyle = sp;
            g.fillRect(0, 0, 512, 512);
            return canvasTex(c);
        })();
        const plateTex = (() => {
            const c = makeCanvas(512, 160);
            const g = c.getContext('2d');
            g.fillStyle = '#16171b';
            g.fillRect(0, 0, 512, 160);
            g.fillStyle = '#d9dadf';
            g.font = '600 46px "Plus Jakarta Sans", sans-serif';
            g.textAlign = 'left';
            g.fillText('SIMPLE CUT', 28, 74);
            g.fillStyle = '#e2a84b';
            g.font = '24px "JetBrains Mono", monospace';
            g.fillText('CINE 35  //  24 FPS', 30, 118);
            return canvasTex(c);
        })();
        const brushedTex = (() => {
            const c = makeCanvas(512, 414);
            const g = c.getContext('2d');
            const gr = g.createLinearGradient(0, 0, 512, 414);
            gr.addColorStop(0, '#5b5e67');
            gr.addColorStop(0.45, '#2b2d33');
            gr.addColorStop(1, '#1a1b1f');
            g.fillStyle = gr;
            g.fillRect(0, 0, 512, 414);
            for (let i = 0; i < 260; i++) {
                g.fillStyle = `rgba(255,255,255,${(Math.random() * 0.05).toFixed(3)})`;
                g.fillRect(0, Math.random() * 414, 512, 1);
            }
            g.fillStyle = 'rgba(255,255,255,0.55)';
            g.font = '28px "JetBrains Mono", monospace';
            g.textAlign = 'center';
            g.fillText('SIMPLE CUT', 256, 214);
            return canvasTex(c);
        })();

        /* ---------- materials ---------- */
        const M = {
            body: new T.MeshStandardMaterial({ color: 0x1c1d22, metalness: 0.55, roughness: 0.4 }),
            dark: new T.MeshStandardMaterial({ color: 0x0f1013, metalness: 0.35, roughness: 0.55 }),
            silver: new T.MeshStandardMaterial({ color: 0xc6c8ce, metalness: 1, roughness: 0.27 }),
            plate: new T.MeshStandardMaterial({ color: 0x8c8f98, metalness: 0.95, roughness: 0.38 }),
            rubber: new T.MeshStandardMaterial({ color: 0x0b0b0c, metalness: 0, roughness: 0.88 }),
            matte: new T.MeshStandardMaterial({ color: 0x08080a, metalness: 0.1, roughness: 0.95 }),
            lens: new T.MeshStandardMaterial({ color: 0x141418, metalness: 0.7, roughness: 0.33, side: T.DoubleSide }),
            red: new T.MeshStandardMaterial({ color: 0xe63946, emissive: 0x7a1018, emissiveIntensity: 0.9, metalness: 0.2, roughness: 0.35 })
        };

        /* ---------- build the camera ---------- */
        const BW = 3.0, BH = 2.6, BD = 4.2;
        const REAR = -2.55;
        const PW = 2.6, PH = 2.1, PT = 0.18;
        const LCD_W = PW - 0.16, LCD_H = PH - 0.16;

        const rig = new T.Group();
        const camBody = new T.Group();
        camBody.position.z = -2.1; // spin around the middle of the whole assembly, not the lens mount
        rig.add(camBody);
        scene.add(rig);

        const add = (geo, mat, x, y, z, parent) => {
            const m = new T.Mesh(geo, mat);
            m.position.set(x || 0, y || 0, z || 0);
            (parent || camBody).add(m);
            return m;
        };

        // main body, rear block, side plates, top plate, baseplate
        add(roundedBox(BW, BH, BD, 0.3, 0.09), M.body, 0, 0, 0);
        add(roundedBox(2.9, 2.4, 0.7, 0.2, 0.05), M.dark, 0, 0, -2.2);
        [BW / 2 + 0.02, -BW / 2 - 0.02].forEach((x) => add(roundedBox(0.05, 1.8, 3.0, 0.1, 0.02), M.plate, x, 0, 0.1));
        add(roundedBox(2.4, 0.08, 3.2, 0.1, 0.02), M.dark, 0, BH / 2 + 0.03, 0);
        add(roundedBox(2.6, 0.25, 3.6, 0.08, 0.03), M.plate, 0, -BH / 2 - 0.1, 0.4);
        for (let i = 0; i < 8; i++) add(new T.BoxGeometry(0.02, 0.07, 1.6), M.matte, -BW / 2 - 0.06, -0.7 + i * 0.2, -0.1);

        // nameplate on the right side
        const plateGeo = new T.PlaneGeometry(1.9, 0.6);
        plateGeo.rotateY(Math.PI / 2);
        add(plateGeo, new T.MeshStandardMaterial({ map: plateTex, metalness: 0.4, roughness: 0.5 }), BW / 2 + 0.056, 0.25, 0.4);

        // top handle
        [-0.9, 1.2].forEach((z) => add(new T.CylinderGeometry(0.1, 0.12, 0.7, 20), M.silver, 0, BH / 2 + 0.4, z));
        const barGeo = new T.CylinderGeometry(0.1, 0.1, 2.5, 24);
        barGeo.rotateX(Math.PI / 2);
        add(barGeo, M.rubber, 0, BH / 2 + 0.78, 0.15);

        // support rails under the lens
        [-0.7, 0.7].forEach((x) => {
            const g = new T.CylinderGeometry(0.07, 0.07, 4.4, 20);
            g.rotateX(Math.PI / 2);
            add(g, M.silver, x, -BH / 2 - 0.35, 2.6);
        });

        // rear details (revealed when the screen swings open)
        add(roundedBox(2.2, 1.4, 0.03, 0.06, 0.01), M.matte, -0.1, -0.1, REAR - 0.005);
        for (let i = 0; i < 3; i++) {
            const g = new T.CylinderGeometry(0.1, 0.1, 0.04, 20);
            g.rotateX(Math.PI / 2);
            add(g, M.silver, -0.9 + i * 0.3, 0.95, REAR - 0.02);
        }
        const recG = new T.CylinderGeometry(0.17, 0.17, 0.06, 28);
        recG.rotateX(Math.PI / 2);
        add(recG, M.red, -1.0, -0.8, REAR - 0.03);
        for (let i = 0; i < 6; i++) add(new T.BoxGeometry(0.34, 0.05, 0.02), M.rubber, 0.35, -0.5 - i * 0.12, REAR - 0.015);

        /* lens: barrel, focus + iris rings, glass */
        const lens = new T.Group();
        lens.position.z = BD / 2;
        camBody.add(lens);
        const lathePts = [[0, 0], [1.12, 0], [1.12, 0.2], [1.3, 0.22], [1.3, 0.5], [1.18, 0.55], [1.18, 3.4], [1.26, 3.42], [1.26, 3.62], [1.1, 3.66], [1.0, 3.6], [1.0, 3.1], [0, 3.1]]
            .map((q) => new T.Vector2(q[0], q[1]));
        const barrelGeo = new T.LatheGeometry(lathePts, 64);
        barrelGeo.rotateX(Math.PI / 2);
        add(barrelGeo, M.lens, 0, 0, 0, lens);

        const ringMesh = (r, len, mat, z) => {
            const g = new T.CylinderGeometry(r, r, len, 72, 1, true);
            g.rotateX(Math.PI / 2);
            return add(g, mat, 0, 0, z, lens);
        };
        const focusRing = ringMesh(1.34, 1.4, new T.MeshStandardMaterial({
            map: scaleTex(['0.6', '1', '1.5', '2', '3', '6', 'INF'], '#0a0a0c', '#ecece4'), metalness: 0.3, roughness: 0.5
        }), 1.4);
        const irisRing = ringMesh(1.31, 0.56, new T.MeshStandardMaterial({
            map: scaleTex(['T2', '2.8', '4', '5.6', '8', '11', '16'], '#0a0a0c', '#e2a84b'), metalness: 0.3, roughness: 0.5
        }), 2.5);
        ringMesh(1.28, 0.28, M.silver, 3.1);

        const glassDisc = new T.Mesh(new T.CircleGeometry(0.98, 64), new T.MeshBasicMaterial({ map: glassTex, toneMapped: false }));
        glassDisc.position.z = 3.12;
        lens.add(glassDisc);
        const DOME_R = 2.0;
        const DOME_TH = 0.5;
        const domeGeo = new T.SphereGeometry(DOME_R, 48, 16, 0, Math.PI * 2, 0, DOME_TH);
        domeGeo.translate(0, -DOME_R * Math.cos(DOME_TH), 0);
        domeGeo.rotateX(Math.PI / 2);
        const dome = new T.Mesh(domeGeo, new T.MeshPhysicalMaterial({
            color: 0x0a0818, metalness: 0.1, roughness: 0.03, clearcoat: 1, clearcoatRoughness: 0.03,
            transparent: true, opacity: 0.5, depthWrite: false, envMapIntensity: 2.2
        }));
        dome.position.z = 3.14;
        lens.add(dome);

        // matte box: two frames, top flag, side flags
        [[6.05, 3.5, 3.0], [6.4, 3.8, 3.3]].forEach((f) => add(frameGeo(f[1], f[2], 2.7, 2.3, 0.18, 0.2), M.matte, 0, 0, f[0]));
        const topFlag = add(new T.BoxGeometry(3.6, 0.05, 1.1), M.matte, 0, 1.72, 6.85);
        topFlag.rotation.x = -0.3;
        [1, -1].forEach((s) => {
            const f = add(new T.BoxGeometry(0.05, 2.7, 1.0), M.matte, s * 1.98, 0, 6.8);
            f.rotation.y = s * 0.25;
        });

        /* flip-out screen, hinged on the left edge of the rear (viewer's left once the camera has turned) */
        const pivot = new T.Group();
        pivot.position.set(BW / 2 - 0.15, 0, REAR - PT / 2 - 0.02);
        camBody.add(pivot);
        const panel = new T.Group();
        panel.position.x = -PW / 2;
        pivot.add(panel);
        add(roundedBox(PW, PH, PT, 0.14, 0.04), M.body, 0, 0, 0, panel);
        const hingeGeo = new T.CylinderGeometry(0.09, 0.09, PH * 0.85, 24);
        add(hingeGeo, M.silver, PW / 2, 0, 0, panel);

        const lcdCanvas = makeCanvas(1560, 1240);
        const lcdCtx = lcdCanvas.getContext('2d');
        const lcdTex = canvasTex(lcdCanvas);
        const lcd = new T.Mesh(new T.PlaneGeometry(LCD_W, LCD_H), new T.MeshBasicMaterial({ map: lcdTex, toneMapped: false }));
        lcd.name = 'lcd';
        lcd.position.z = PT / 2 + 0.004;
        panel.add(lcd);
        const labelGeo = new T.PlaneGeometry(PW - 0.1, PH - 0.1);
        labelGeo.rotateY(Math.PI);
        add(labelGeo, new T.MeshStandardMaterial({ map: brushedTex, metalness: 0.8, roughness: 0.4 }), 0, 0, -PT / 2 - 0.004, panel);
        const anchor = new T.Object3D();
        anchor.position.z = PT / 2 + 0.004;
        panel.add(anchor);

        /* ---------- LCD picture ---------- */
        const drawLCD = () => {
            const g = lcdCtx;
            const w = lcdCanvas.width;
            const h = lcdCanvas.height;
            g.fillStyle = '#060608';
            g.fillRect(0, 0, w, h);
            g.fillStyle = 'rgba(255,255,255,0.035)';
            for (let y = 0; y < h; y += 4) g.fillRect(0, y, w, 1);
            g.strokeStyle = 'rgba(243,240,230,0.6)';
            g.lineWidth = 5;
            const L = 90;
            const m = 80;
            [[m, m, 1, 1], [w - m, m, -1, 1], [m, h - m, 1, -1], [w - m, h - m, -1, -1]].forEach((c) => {
                g.beginPath();
                g.moveTo(c[0] + c[2] * L, c[1]);
                g.lineTo(c[0], c[1]);
                g.lineTo(c[0], c[1] + c[3] * L);
                g.stroke();
            });
            g.font = '30px "JetBrains Mono", monospace';
            g.textBaseline = 'middle';
            if (Math.floor(performance.now() / 550) % 2 === 0) {
                g.fillStyle = '#e63946';
                g.beginPath();
                g.arc(160, 130, 13, 0, Math.PI * 2);
                g.fill();
            }
            g.fillStyle = '#f3f0e6';
            g.textAlign = 'left';
            g.fillText('REC', 190, 132);
            const tcEl = document.getElementById('cr-tc');
            const tc = (tcEl && tcEl.textContent) || '00:00:00:00';
            g.fillStyle = '#96948e';
            g.textAlign = 'right';
            g.fillText(tc, w - 160, 132);
            g.textAlign = 'center';
            g.fillStyle = '#e2a84b';
            g.font = '30px "JetBrains Mono", monospace';
            g.fillText("SCENE 02 // INT. AUTEUR'S NOTES", w / 2, h / 2 - 105);
            const serif = '"Cormorant Garamond", Georgia, serif';
            const a = "The Director's ";
            const b = 'Statement';
            g.textAlign = 'left';
            g.font = `500 104px ${serif}`;
            const wa = g.measureText(a).width;
            g.font = `italic 400 104px ${serif}`;
            const wb = g.measureText(b).width;
            const x0 = (w - wa - wb) / 2;
            g.font = `500 104px ${serif}`;
            g.fillStyle = '#f3f0e6';
            g.fillText(a, x0, h / 2 + 10);
            g.font = `italic 400 104px ${serif}`;
            g.fillStyle = '#e2a84b';
            g.fillText(b, x0 + wa, h / 2 + 10);
            g.font = '28px "JetBrains Mono", monospace';
            g.fillStyle = '#96948e';
            g.textAlign = 'left';
            g.fillText('24 FPS  \u2022  ISO 800', 160, h - 130);
            g.textAlign = 'right';
            g.fillText('SIMPLE CUT PROD.', w - 160, h - 130);
            lcdTex.needsUpdate = true;
        };
        drawLCD();
        if (document.fonts && document.fonts.ready) document.fonts.ready.then(drawLCD);

        /* ---------- sizing + choreography ---------- */
        let vh = window.innerHeight;
        let fitDist = 16;
        let finalDist = 2.2;
        let revealTop = 0;
        let revealH = 1;
        let visible = false;
        let lastOpen = 0;
        let lastZoom = 0;
        const look = new T.Vector3();
        const tmp = new T.Vector3();

        const measure = () => {
            const w = stage.clientWidth || window.innerWidth;
            const h = stage.clientHeight || window.innerHeight;
            vh = window.innerHeight;
            renderer.setSize(w, h, false);
            cam.aspect = w / h;
            cam.updateProjectionMatrix();
            const t = Math.tan(T.MathUtils.degToRad(cam.fov / 2));
            fitDist = Math.max(11 / (2 * t * cam.aspect), 9 / (2 * t));
            finalDist = Math.min(LCD_H / (2 * t), LCD_W / (2 * t * cam.aspect)) * 0.97;
            // HTML copy of the screen = the 3D screen at full zoom (cover fit, same 3% overscan as finalDist)
            finalInner.style.transform = `translate(-50%, -50%) scale(${(Math.max(w / 1560, h / 1240) / 0.97).toFixed(5)})`;
            revealTop = reveal.getBoundingClientRect().top + window.scrollY;
            revealH = reveal.offsetHeight;
        };

        const render = (scrollPos) => {
            const top = revealTop - scrollPos;
            visible = !(top + revealH < -50 || top > vh + 50);
            if (!visible) return;

            const total = Math.max(1, revealH - vh);
            const p = clamp01(-top / total);                              // progress while pinned
            const enter = easeOut(clamp01((vh - top) / (vh * 0.9)));      // slide in before pin

            const base = lerp(0.5, 0.22, seg(p, 0, 0.14));                // 1. lens faces us, slow drift
            const turn = easeInOut(seg(p, 0.14, 0.44));                   // 2. turn around (level, no tilt)
            const open = easeInOut(seg(p, 0.44, 0.60));                   // 3. open screen
            const panT = easeInOut(seg(p, 0.58, 0.76));                   // 4a. glide until the screen is centered
            const zoomT = easeInOut(seg(p, 0.66, 0.94));                  // 4b. then dolly straight into it
            lastOpen = open;
            lastZoom = zoomT;

            rig.rotation.set(0, lerp(base, Math.PI, turn), 0);
            rig.position.set(0, -(1 - enter) * 5, 0);
            pivot.rotation.y = -Math.PI * open;
            focusRing.rotation.z = p * 9.5;
            irisRing.rotation.z = -p * 6;

            rig.updateMatrixWorld(true);
            anchor.getWorldPosition(tmp);
            look.set(-PW * 0.5 * open, 0, 0).lerp(tmp, panT);
            const dist = Math.exp(lerp(Math.log(fitDist), Math.log(finalDist), zoomT));
            cam.position.set(look.x, look.y + (1 - zoomT) * dist * 0.08, look.z + dist);
            cam.lookAt(look);

            stage.style.opacity = enter.toFixed(3);
            finalEl.style.opacity = easeInOut(seg(p, 0.9, 0.96)).toFixed(3);
            renderer.render(scene, cam);
        };

        /* ---------- damped scroll loop (display-rate, frame-rate independent) ---------- */
        let target = window.scrollY;
        let current = target;
        let last = 0;
        let running = false;
        const SMOOTH = 9; // higher = snappier, lower = silkier

        const frame = (now) => {
            const dt = Math.min(0.05, (now - last) / 1000 || 0.016);
            last = now;
            let diff = target - current;
            if (Math.abs(diff) > vh * 4) {            // big jump (nav click): do not crawl
                current = target - Math.sign(diff) * vh * 4;
                diff = target - current;
            }
            if (Math.abs(diff) < 0.15) {
                current = target;
                render(current);
                running = false;
                return;
            }
            current += diff * (1 - Math.exp(-dt * SMOOTH));
            render(current);
            requestAnimationFrame(frame);
        };
        const kick = () => {
            target = window.scrollY;
            if (!running) {
                running = true;
                last = performance.now();
                requestAnimationFrame(frame);
            }
        };

        measure();
        render(current);
        window.addEventListener('scroll', kick, { passive: true });
        const remeasure = () => {
            measure();
            target = current = window.scrollY;
            render(current);
        };
        window.addEventListener('resize', remeasure);
        window.addEventListener('load', remeasure);

        // keep the screen clock ticking while the screen is on view
        setInterval(() => {
            if (visible && !running && lastOpen > 0.3 && lastZoom < 0.9) {
                drawLCD();
                renderer.render(scene, cam);
            }
        }, 100);
    };

    if (reveal) {
        if (reduceMotion || !window.THREE || !crCanvas) {
            reveal.style.display = 'none';
        } else {
            try {
                initCameraReveal();
            } catch (err) {
                console.warn('Camera reveal off:', err);
                reveal.style.display = 'none';
            }
        }
    }

    /* ==========================================
       2. 3D PERSPECTIVE TILT CARDS (DESKTOP ONLY)
    ========================================== */
    const isTouchDevice = window.matchMedia('(hover: none), (pointer: coarse)').matches;
    if (!isTouchDevice) {
        const tiltCards = document.querySelectorAll('.tilt-card');
        tiltCards.forEach((card) => {
            const maxTilt = parseFloat(card.dataset.tiltMax) || 6;
            const glare = card.querySelector('.card-glare');

            card.addEventListener('mousemove', (e) => {
                const rect = card.getBoundingClientRect();
                const x = e.clientX - rect.left;
                const y = e.clientY - rect.top;
                const centerX = rect.width / 2;
                const centerY = rect.height / 2;

                const rotateX = ((y - centerY) / centerY) * -maxTilt;
                const rotateY = ((x - centerX) / centerX) * maxTilt;

                card.style.transform = `perspective(1000px) rotateX(${rotateX.toFixed(2)}deg) rotateY(${rotateY.toFixed(2)}deg) scale3d(1.01, 1.01, 1.01)`;

                if (glare) {
                    const percentX = (x / rect.width) * 100;
                    const percentY = (y / rect.height) * 100;
                    glare.style.background = `radial-gradient(circle at ${percentX}% ${percentY}%, rgba(226, 168, 75, 0.18), transparent 65%)`;
                }
            });

            card.addEventListener('mouseleave', () => {
                card.style.transform = 'perspective(1000px) rotateX(0deg) rotateY(0deg) scale3d(1, 1, 1)';
            });
        });
    }

    /* ==========================================
       3. LIVE SMPTE TIMECODE & LETTERBOX TOGGLE
    ========================================== */
    const timecodeEls = document.querySelectorAll('#timecode, #cr-tc');
    const startTime = performance.now();
    setInterval(() => {
        if (!timecodeEls.length) return;
        const elapsed = performance.now() - startTime;
        const hrs = String(Math.floor(elapsed / 3600000)).padStart(2, '0');
        const mins = String(Math.floor((elapsed % 3600000) / 60000)).padStart(2, '0');
        const secs = String(Math.floor((elapsed % 60000) / 1000)).padStart(2, '0');
        const frames = String(Math.floor(((elapsed % 1000) / 1000) * 24)).padStart(2, '0');
        timecodeEls.forEach((el) => { el.textContent = `${hrs}:${mins}:${secs}:${frames}`; });
    }, 1000 / 24);

    const aspectBtn = document.getElementById('aspect-toggle');
    if (aspectBtn) {
        aspectBtn.addEventListener('click', () => {
            document.body.classList.toggle('letterbox-active');
        });
    }

    /* ==========================================
       4. CUSTOM INTERACTIVE CURSOR (DESKTOP)
    ========================================== */
    const cursorDot = document.querySelector('.cursor-dot');
    const cursorRing = document.querySelector('.cursor-ring');
    if (!isTouchDevice && cursorDot && cursorRing) {
        window.addEventListener('mousemove', (e) => {
            cursorDot.style.left = `${e.clientX}px`;
            cursorDot.style.top = `${e.clientY}px`;
            cursorRing.style.left = `${e.clientX}px`;
            cursorRing.style.top = `${e.clientY}px`;
        });

        document.querySelectorAll('a, button, .portfolio-item').forEach((el) => {
            el.addEventListener('mouseenter', () => document.body.classList.add('cursor-hover'));
            el.addEventListener('mouseleave', () => document.body.classList.remove('cursor-hover'));
        });
    }

    /* ==========================================
       5. PORTFOLIO FILTERING & MOBILE NAVIGATION
    ========================================== */
    const filterBtns = document.querySelectorAll('.filter-btn');
    const portfolioItems = document.querySelectorAll('.portfolio-item');

    filterBtns.forEach((btn) => {
        btn.addEventListener('click', () => {
            filterBtns.forEach((b) => b.classList.remove('active'));
            btn.classList.add('active');
            const filter = btn.dataset.filter;

            portfolioItems.forEach((item) => {
                const match = filter === 'all' || item.dataset.category === filter;
                item.style.display = match ? 'block' : 'none';
            });
        });
    });

    const hamburger = document.querySelector('.hamburger');
    const navMenu = document.querySelector('.nav-menu');
    const navLinks = document.querySelectorAll('.nav-link[href^="#"]');
    const navSections = Array.from(navLinks)
        .map((link) => document.getElementById(link.getAttribute('href').slice(1)))
        .filter(Boolean);

    const updateActiveNavLink = () => {
        const activationPoint = window.scrollY + window.innerHeight * 0.35;
        let activeSection = navSections[0];

        navSections.forEach((section) => {
            if (section.offsetTop <= activationPoint) {
                activeSection = section;
            }
        });

        navLinks.forEach((link) => {
            link.classList.toggle(
                'active',
                link.getAttribute('href') === `#${activeSection.id}`
            );
        });
    };

    window.addEventListener('scroll', updateActiveNavLink, { passive: true });
    updateActiveNavLink();

    if (hamburger && navMenu) {
        hamburger.addEventListener('click', () => {
            hamburger.classList.toggle('active');
            navMenu.classList.toggle('active');
        });
        document.querySelectorAll('.nav-link').forEach((link) => {
            link.addEventListener('click', () => {
                hamburger.classList.remove('active');
                navMenu.classList.remove('active');
            });
        });
    }

    /* ==========================================
       6. SCROLL REVEAL & SKILL BAR ANIMATIONS
    ========================================== */
    const observer = new IntersectionObserver(
        (entries) => {
            entries.forEach((entry) => {
                if (entry.isIntersecting) {
                    entry.target.classList.add('visible');
                    entry.target.querySelectorAll('.skill-fill').forEach((bar) => {
                        bar.style.width = bar.dataset.width;
                    });
                }
            });
        },
        { threshold: 0.12 }
    );

    document.querySelectorAll('.reveal').forEach((el) => observer.observe(el));

    /* ==========================================
       7. TESTIMONIALS CAROUSEL
    ========================================== */
    const testimonials = document.querySelectorAll('.testimonial');
    const dots = document.querySelectorAll('.dot');
    let currentSlide = 0;

    const showSlide = (index) => {
        testimonials.forEach((t, i) => t.classList.toggle('active', i === index));
        dots.forEach((d, i) => d.classList.toggle('active', i === index));
        currentSlide = index;
    };

    dots.forEach((dot, idx) => {
        dot.addEventListener('click', () => showSlide(idx));
    });

    setInterval(() => {
        if (testimonials.length > 0) {
            showSlide((currentSlide + 1) % testimonials.length);
        }
    }, 6000);
});