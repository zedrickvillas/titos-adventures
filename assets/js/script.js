/* ---------------------------------------------------------
   Hero Canvas Animation: Sticky Hiking Adventure
--------------------------------------------------------- */
const initHeroCanvas = () => {
    const canvas = document.getElementById('hero-canvas');
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    let width, height;
    
    // Day/Night and Theme Config
    const currentHour = new Date().getHours();
    let isNight = currentHour < 6 || currentHour > 18;
    let themeProgress = isNight ? 1 : 0; // 0 = day, 1 = night
    document.body.dataset.theme = isNight ? 'dark' : 'light';

    const themes = {
        night: {
            skyTop: [2, 13, 9],    // RGB
            skyBottom: [5, 24, 18],
            mountains: [[3, 10, 8], [5, 17, 13], [8, 26, 20]],
            mountainHatch: 'rgba(255,255,255,0.03)',
            celestial: [241, 245, 249],
            celestialGlow: 'rgba(241, 245, 249, 0.3)',
            treeColor: [2, 8, 6]
        },
        day: {
            skyTop: [15, 23, 42],
            skyBottom: [148, 163, 184],
            mountains: [[6, 78, 59], [6, 95, 70], [45, 106, 79]],
            mountainHatch: 'rgba(255,255,255,0.05)',
            celestial: [251, 191, 36],
            celestialGlow: 'rgba(251, 191, 36, 0.4)',
            treeColor: [2, 44, 34]
        }
    };

    const lerp = (a, b, t) => a + (b - a) * t;
    const lerpCol = (c1, c2, t) => {
        const r = Math.round(lerp(c1[0], c2[0], t));
        const g = Math.round(lerp(c1[1], c2[1], t));
        const b = Math.round(lerp(c1[2], c2[2], t));
        return `rgb(${r}, ${g}, ${b})`;
    };

    const getCurrentTheme = () => {
        const t = themeProgress;
        const d = themes.day;
        const n = themes.night;
        return {
            skyTop: lerpCol(d.skyTop, n.skyTop, t),
            skyBottom: lerpCol(d.skyBottom, n.skyBottom, t),
            mountains: d.mountains.map((m, i) => lerpCol(m, n.mountains[i], t)),
            celestial: lerpCol(d.celestial, n.celestial, t),
            treeColor: lerpCol(d.treeColor, n.treeColor, t),
            mountainHatch: isNight ? n.mountainHatch : d.mountainHatch,
            celestialGlow: isNight ? n.celestialGlow : d.celestialGlow
        };
    };

    // State
    let hikers = [];
    let flagPlantTime = null;
    let mountains = []; 
    let trees = [];
    let stars = [];
    let mouse = { x: -1000, y: -1000 };

    const resize = () => {
        width = canvas.width = window.innerWidth;
        height = canvas.height = window.innerHeight;
        generateEnvironment();
        resetHikers();
    };

    // Lightweight seeded PRNG so trees/stars are always the same
    const seededRand = (seed) => {
        let s = seed;
        return () => { s = (s * 1664525 + 1013904223) & 0xffffffff; return (s >>> 0) / 0xffffffff; };
    };

    // Fixed mountain profiles: each layer is an array of [xFrac, yFrac] relative points.
    // These never change on resize — they just scale with width/height.
    const isMobile = () => width < 768;

    const mountainDefs = [
        // Layer 0 — back (distant, low)
        [
            [-0.05, 0.88], [0.12, 0.78], [0.28, 0.82], [0.42, 0.72], [0.55, 0.76],
            [0.68, 0.68], [0.80, 0.75], [0.92, 0.80], [1.05, 0.86]
        ],
        // Layer 1 — middle
        [
            [-0.05, 0.95], [0.10, 0.82], [0.22, 0.70], [0.35, 0.75], [0.48, 0.58],
            [0.60, 0.72], [0.73, 0.65], [0.85, 0.78], [1.05, 0.90]
        ],
        // Layer 2 — main (front), peak always at center
        [
            [-0.05, 1.0], [0.08, 0.88], [0.22, 0.78], [0.35, 0.85],
            [0.50, 0.30], // <-- PEAK: center, high up
            [0.65, 0.85], [0.78, 0.78], [0.92, 0.88], [1.05, 1.0]
        ]
    ];

    // Mobile shifts the peak slightly lower so it fits the viewport
    const getMobilePeakY = () => isMobile() ? 0.38 : 0.30;

    const buildMountainPts = (defIndex) => {
        const def = mountainDefs[defIndex].map(([xf, yf]) => {
            let yFinal = yf;
            // Adjust main peak for mobile/desktop
            if (defIndex === 2 && xf === 0.50) yFinal = getMobilePeakY();
            return { x: width * xf, y: height * yFinal };
        });
        return def;
    };

    const generateEnvironment = () => {
        mountains = [0, 1, 2].map(i => buildMountainPts(i));

        // Deterministic trees using seeded RNG
        const rng = seededRand(42);
        trees = [];
        for (let i = 0; i < 80; i++) {
            const tx = rng() * width;
            const ty = getYAtX(tx);
            if (ty > height * 0.45) {
                trees.push({
                    x: tx, y: ty,
                    scale: 0.4 + rng() * 0.7,
                    type: rng() > 0.35 ? 'pine' : 'bush'
                });
            }
        }

        // Deterministic stars
        const srng = seededRand(137);
        stars = Array.from({ length: 150 }, () => ({
            x: srng() * width, y: srng() * height * 0.65,
            s: 0.5 + srng() * 1.2, o: srng()
        }));
    };

    // Evaluate a quadratic bezier at parameter t
    const evalBez = (p0, pc, p1, t) => ({
        x: (1-t)*(1-t)*p0.x + 2*t*(1-t)*pc.x + t*t*p1.x,
        y: (1-t)*(1-t)*p0.y + 2*t*(1-t)*pc.y + t*t*p1.y
    });

    // Build the list of bezier segments matching buildMountainPath, for a given points array
    const getMtnSegs = (pts) => {
        const segs = [];
        for (let i = 0; i < pts.length - 1; i++) {
            const p0 = i === 0
                ? { x: pts[0].x, y: pts[0].y }
                : { x: (pts[i-1].x + pts[i].x)/2, y: (pts[i-1].y + pts[i].y)/2 };
            const p1 = i === pts.length - 2
                ? { x: pts[pts.length-1].x, y: pts[pts.length-1].y }
                : { x: (pts[i].x + pts[i+1].x)/2, y: (pts[i].y + pts[i+1].y)/2 };
            segs.push({ p0, pc:{ x: pts[i].x, y: pts[i].y }, p1 });
        }
        return segs;
    };

    // Get the true Y on the bezier mountain surface at a given X
    const getYAtX = (x) => {
        const pts = mountains[2];
        if (!pts) return height;
        for (const { p0, pc, p1 } of getMtnSegs(pts)) {
            const xMin = Math.min(p0.x, p1.x) - 1;
            const xMax = Math.max(p0.x, p1.x) + 1;
            if (x < xMin || x > xMax) continue;
            // Solve quadratic for t: (p0x - 2pcx + p1x)*t^2 + 2*(pcx-p0x)*t + (p0x-x) = 0
            const a = p0.x - 2*pc.x + p1.x;
            const b = 2*(pc.x - p0.x);
            const c = p0.x - x;
            let t = 0.5;
            if (Math.abs(a) < 0.5) {
                t = Math.abs(b) < 0.001 ? 0 : -c / b;
            } else {
                const disc = b*b - 4*a*c;
                if (disc < 0) continue;
                const sq = Math.sqrt(disc);
                const t1 = (-b + sq) / (2*a);
                const t2 = (-b - sq) / (2*a);
                t = (t1 >= -0.01 && t1 <= 1.01) ? t1 : t2;
            }
            if (t < -0.01 || t > 1.01) continue;
            t = Math.max(0, Math.min(1, t));
            return evalBez(p0, pc, p1, t).y;
        }
        return height;
    };

    // Get the analytically-correct visual peak point of the main mountain
    const getPeakPoint = () => {
        const pts = mountains[2];
        if (!pts) return { x: width / 2, y: height / 2 };
        // Find which control point is highest (min y)
        const peakIdx = pts.reduce((mi, p, i) => p.y < pts[mi].y ? i : mi, 0);
        if (peakIdx === 0 || peakIdx >= pts.length - 1) return { x: pts[peakIdx].x, y: pts[peakIdx].y };
        // Build the bezier segment that has this control point
        const p0 = { x: (pts[peakIdx-1].x + pts[peakIdx].x)/2, y: (pts[peakIdx-1].y + pts[peakIdx].y)/2 };
        const pc = { x: pts[peakIdx].x, y: pts[peakIdx].y };
        const p1 = { x: (pts[peakIdx].x + pts[peakIdx+1].x)/2, y: (pts[peakIdx].y + pts[peakIdx+1].y)/2 };
        // t* = (p0.y - pc.y) / (p0.y - 2*pc.y + p1.y) minimises y on the bezier
        const denom = p0.y - 2*pc.y + p1.y;
        const t = Math.abs(denom) < 0.001 ? 0.5 : Math.max(0, Math.min(1, (p0.y - pc.y) / denom));
        return evalBez(p0, pc, p1, t);
    };

    // Draw a mountain path using quadratic bezier curves for smooth silhouette
    const buildMountainPath = (pts) => {
        ctx.beginPath();
        ctx.moveTo(-20, height);
        ctx.lineTo(pts[0].x, pts[0].y);
        for (let i = 0; i < pts.length - 1; i++) {
            const mx = (pts[i].x + pts[i + 1].x) / 2;
            const my = (pts[i].y + pts[i + 1].y) / 2;
            ctx.quadraticCurveTo(pts[i].x, pts[i].y, mx, my);
        }
        const last = pts[pts.length - 1];
        ctx.lineTo(last.x, last.y);
        ctx.lineTo(width + 20, height);
        ctx.closePath();
    };

    const drawSky = (theme) => {
        const grad = ctx.createLinearGradient(0, 0, 0, height);
        grad.addColorStop(0, theme.skyTop);
        grad.addColorStop(1, theme.skyBottom);
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, width, height);

        if (themeProgress > 0.2) {
            stars.forEach(s => {
                ctx.fillStyle = `rgba(255,255,255,${(themeProgress - 0.2) * (0.3 + Math.sin(Date.now()*0.001 + s.o)*0.3)})`;
                ctx.beginPath(); ctx.arc(s.x, s.y, s.s, 0, Math.PI * 2); ctx.fill();
            });
        }

        const cx = width * 0.85, cy = height * 0.18;
        ctx.shadowBlur = themeProgress * 30 + 10;
        ctx.shadowColor = theme.celestial === themes.day.celestial ? 'rgba(251, 191, 36, 0.4)' : 'rgba(241, 245, 249, 0.3)';
        ctx.fillStyle = theme.celestial;
        ctx.beginPath(); ctx.arc(cx, cy, 35, 0, Math.PI * 2); ctx.fill();
        ctx.shadowBlur = 0;
    };

    const drawMountains = (theme) => {
        mountains.forEach((pts, idx) => {
            const peakPt = pts.reduce((a, b) => (b.y < a.y ? b : a));

            // --- Gradient fill per layer ---
            const grad = ctx.createLinearGradient(peakPt.x, peakPt.y, peakPt.x, height);
            const baseCol = theme.mountains[idx];
            if (idx === 0) {
                grad.addColorStop(0, baseCol);
                grad.addColorStop(1, baseCol);
            } else if (idx === 1) {
                grad.addColorStop(0, baseCol);
                grad.addColorStop(0.6, baseCol);
                grad.addColorStop(1, 'rgba(0,0,0,0.18)');
            } else {
                // Main mountain: lighter highlight near peak, darker at base
                grad.addColorStop(0, themeProgress > 0.5 ? 'rgb(30,50,45)' : 'rgb(55,120,90)');
                grad.addColorStop(0.35, baseCol);
                grad.addColorStop(1, 'rgba(0,0,0,0.25)');
            }

            buildMountainPath(pts);
            ctx.fillStyle = grad;
            ctx.fill();

            if (idx === 2) {
                // --- Ridge shadow lines (follow the slope, don't cross it) ---
                ctx.save();
                buildMountainPath(pts);
                ctx.clip(); // clip all drawing to the mountain shape

                ctx.strokeStyle = themeProgress > 0.5
                    ? 'rgba(255,255,255,0.04)'
                    : 'rgba(0,0,0,0.06)';
                ctx.lineWidth = 1.5;
                // Draw subtle diagonal shading lines over the mountain face
                for (let sx = peakPt.x - width * 0.6; sx < peakPt.x + width * 0.6; sx += 28) {
                    ctx.beginPath();
                    ctx.moveTo(sx, peakPt.y - 20);
                    ctx.lineTo(sx - 60, height);
                    ctx.stroke();
                }

                // --- Snow cap at the summit ---
                const snowSize = isMobile() ? width * 0.06 : width * 0.055;
                const snowGrad = ctx.createRadialGradient(
                    peakPt.x, peakPt.y, 0,
                    peakPt.x, peakPt.y, snowSize
                );
                const snowOpacity = themeProgress > 0.5 ? 0.55 : 0.85;
                snowGrad.addColorStop(0, `rgba(240,248,255,${snowOpacity})`);
                snowGrad.addColorStop(0.5, `rgba(220,235,245,${snowOpacity * 0.6})`);
                snowGrad.addColorStop(1, 'rgba(200,220,235,0)');

                ctx.beginPath();
                ctx.ellipse(peakPt.x, peakPt.y + snowSize * 0.4, snowSize, snowSize * 0.7, 0, 0, Math.PI * 2);
                ctx.fillStyle = snowGrad;
                ctx.fill();

                // Crisp snow line edge
                ctx.strokeStyle = `rgba(255,255,255,${snowOpacity * 0.5})`;
                ctx.lineWidth = 1;
                ctx.beginPath();
                ctx.ellipse(peakPt.x, peakPt.y + snowSize * 0.4, snowSize * 0.95, snowSize * 0.65, 0, 0, Math.PI);
                ctx.stroke();

                ctx.restore();
            }
        });
    };

    const drawEnvironment = (theme) => {
        ctx.fillStyle = theme.treeColor;
        trees.forEach(tr => {
            if (tr.type === 'pine') {
                ctx.beginPath();
                ctx.moveTo(tr.x, tr.y);
                ctx.lineTo(tr.x - 7 * tr.scale, tr.y + 18 * tr.scale);
                ctx.lineTo(tr.x + 7 * tr.scale, tr.y + 18 * tr.scale);
                ctx.fill();
            } else {
                ctx.beginPath(); ctx.arc(tr.x, tr.y + 5, 5 * tr.scale, 0, Math.PI * 2); ctx.fill();
            }
        });
    };

    const drawHiker = (h) => {
        const time = Date.now() * 0.01 + h.cycle;
        const celebrating = !!flagPlantTime;

        ctx.strokeStyle = '#fff';
        ctx.lineWidth = 2.5;
        ctx.lineCap = 'round';
        ctx.lineCap  = 'round';
        ctx.lineJoin = 'round';

        // ── Proportions: 7.5-head rule, figure ~56px total ──
        // Local space: (0,0) = foot pivot, negative-y = upward
        const HU  = 8;            // 1 head unit in pixels
        const HR  = HU / 2;       // head radius = 4px
        const FY  = 0;            // foot
        const KY  = -(HU * 1.4); // knee  (-11)
        const HpY = -(HU * 2.8); // hip   (-22) — midpoint of body
        const NAV = -(HU * 3.5); // navel (-28) — elbow level
        const SHY = -(HU * 4.4); // shoulder (-35)
        const NEY = -(HU * 4.9); // neck (-39)
        const HDY = -(HU * 5.5); // head centre (-44)
        const UA  = HU;           // upper-arm length (8)
        const FA  = HU;           // forearm  length  (8)

        if (celebrating) {
            // ── Summit celebration ──
            const bounce = Math.abs(Math.sin(time * 0.38 + h.cycle * 0.5)) * 16;
            ctx.save();
            ctx.translate(h.x, h.y - bounce);
            ctx.strokeStyle = '#fff';
            ctx.lineWidth = 2;

            // Head + spine
            ctx.beginPath(); ctx.arc(0, HDY, HR, 0, Math.PI * 2); ctx.stroke();
            ctx.beginPath(); ctx.moveTo(0, NEY); ctx.lineTo(0, HpY); ctx.stroke();

            // Backpack (rounded rect behind body)
            ctx.strokeStyle = 'rgba(255,255,255,0.55)';
            ctx.lineWidth = 1.5;
            ctx.beginPath(); ctx.roundRect(-8, SHY, 6, 11, 2); ctx.stroke();
            ctx.strokeStyle = '#fff'; ctx.lineWidth = 2;

            // Arms raised & waving (upper-arm UP, forearm further up)
            const aw = Math.sin(time * 0.85 + h.cycle) * 15;
            // Right: shoulder → elbow (up+right) → hand (above head)
            ctx.beginPath();
            ctx.moveTo(0, SHY);
            ctx.lineTo(UA * 0.5 + aw * 0.3, SHY - UA * 0.6);
            ctx.lineTo(UA * 0.7 + aw,       SHY - UA * 1.3);
            ctx.stroke();
            // Left
            ctx.beginPath();
            ctx.moveTo(0, SHY);
            ctx.lineTo(-(UA * 0.5 + aw * 0.3), SHY - UA * 0.6);
            ctx.lineTo(-(UA * 0.7 + aw),       SHY - UA * 1.3);
            ctx.stroke();

            // Legs: jumping-jack spread with knees
            const ls = Math.abs(Math.sin(time * 0.5 + h.cycle)) * 8;
            ctx.beginPath(); ctx.moveTo(0, HpY); ctx.lineTo(5 + ls, KY); ctx.lineTo(3 + ls * 0.6, FY); ctx.stroke();
            ctx.beginPath(); ctx.moveTo(0, HpY); ctx.lineTo(-5 - ls, KY); ctx.lineTo(-3 - ls * 0.6, FY); ctx.stroke();

            ctx.restore();

        } else {
            // ── Walking / climbing ──

            // Slope detection
            const la    = 14;
            const nextY = getYAtX(h.x + la);
            const slope = (nextY - h.y) / la;               // +ve=down, -ve=uphill canvas
            const climb = Math.max(0, Math.min(1, -slope * 5)); // 0=flat, 1=steep

            let jumpLift = 0;
            if (h.isJumping) jumpLift = Math.sin(h.jumpProgress * Math.PI) * 50;
            const bounce = Math.abs(Math.sin(time * 0.65)) * (2.5 - climb);

            // Tilt body forward into slope
            const groundAngle = Math.atan2(nextY - h.y, la);
            const bodyRot     = groundAngle * 0.45 + climb * 0.18;

            ctx.save();
            ctx.translate(h.x, h.y - bounce - jumpLift);
            ctx.rotate(bodyRot);

            ctx.strokeStyle = '#fff';
            ctx.lineWidth = 2;

            // Head + spine
            ctx.beginPath(); ctx.arc(0, HDY, HR, 0, Math.PI * 2); ctx.stroke();
            ctx.beginPath(); ctx.moveTo(0, NEY); ctx.lineTo(0, HpY); ctx.stroke();

            // Backpack
            ctx.strokeStyle = 'rgba(255,255,255,0.50)';
            ctx.lineWidth = 1.5;
            ctx.beginPath(); ctx.roundRect(-8, SHY, 6, 11, 2); ctx.stroke();
            // Shoulder strap
            ctx.beginPath(); ctx.moveTo(-2, SHY); ctx.lineTo(-2, SHY + 9); ctx.stroke();
            ctx.strokeStyle = '#fff';
            ctx.lineWidth = 2;

            // Gait
            const strideAmp = h.isWaving ? 3 : Math.max(3, 10 - climb * 6);
            const phase     = time * 0.7;
            const stride    = Math.sin(phase) * strideAmp;

            // LEGS: hip → knee → foot (equal thigh + shin)
            const kYv = KY + climb * 2;           // knee rises on steep sections
            ctx.beginPath(); ctx.moveTo(0, HpY); ctx.lineTo(stride * 0.5, kYv); ctx.lineTo(stride, FY); ctx.stroke();
            ctx.beginPath(); ctx.moveTo(0, HpY); ctx.lineTo(-stride * 0.5, kYv); ctx.lineTo(-stride, FY); ctx.stroke();

            // ARMS: shoulder → elbow → hand
            // Counter-swing: right arm back when right leg fwd
            const armSwing = -stride * 0.65;

            if (h.isWaving) {
                // Both arms wave up toward sky
                const wv = Math.sin(time * 0.85) * 12;
                // Right: elbow up-right, hand further up
                ctx.beginPath();
                ctx.moveTo(0, SHY);
                ctx.lineTo(UA * 0.5 + wv * 0.3, SHY - UA * 0.5);
                ctx.lineTo(UA * 0.6 + wv,       SHY - UA * 1.2);
                ctx.stroke();
                // Left
                ctx.beginPath();
                ctx.moveTo(0, SHY);
                ctx.lineTo(-(UA * 0.5 + wv * 0.3), SHY - UA * 0.5);
                ctx.lineTo(-(UA * 0.6 + wv),       SHY - UA * 1.2);
                ctx.stroke();

            } else if (climb > 0.3) {
                // Climbing: right arm grips pole forward,  left reaches forward-down
                const grip = Math.sin(phase + Math.PI) * 2.5;

                // Right arm: plants pole — elbow bent fwd, hand at navel height
                const rEx = UA * 0.55 + grip, rEy = SHY + UA * 0.55;
                const rHx = UA * 0.85 + grip, rHy = NAV + 1;
                ctx.beginPath(); ctx.moveTo(0, SHY); ctx.lineTo(rEx, rEy); ctx.lineTo(rHx, rHy); ctx.stroke();

                // Left arm: reaches forward
                const lEx = UA * 0.45 - grip, lEy = SHY + UA * 0.45;
                const lHx = UA * 0.7  - grip, lHy = NAV + 3;
                ctx.beginPath(); ctx.moveTo(0, SHY); ctx.lineTo(lEx, lEy); ctx.lineTo(lHx, lHy); ctx.stroke();

                // Trekking pole (tan/wood color)
                ctx.strokeStyle = 'rgba(255,215,150,0.85)';
                ctx.lineWidth = 1.5;
                ctx.beginPath(); ctx.moveTo(rHx, rHy); ctx.lineTo(rHx + 7, FY + 1); ctx.stroke();
                ctx.strokeStyle = '#fff'; ctx.lineWidth = 2;

            } else {
                // Normal walk: arms counter-swing, naturalelbow bend
                // Right arm: elbow at (armSwing*0.4+3, NAV+6), hand at (armSwing+2, NAV+2)
                const rEx = armSwing * 0.4 + 3, rEy = SHY + UA * 0.55;
                const rHx = armSwing + 2,        rHy = NAV;
                ctx.beginPath(); ctx.moveTo(0, SHY); ctx.lineTo(rEx, rEy); ctx.lineTo(rHx, rHy); ctx.stroke();

                // Left arm (opposite swing)
                const lEx = -armSwing * 0.4 - 3, lEy = SHY + UA * 0.55;
                const lHx = -armSwing - 2,        lHy = NAV;
                ctx.beginPath(); ctx.moveTo(0, SHY); ctx.lineTo(lEx, lEy); ctx.lineTo(lHx, lHy); ctx.stroke();

                // Trekking pole from right hand, tip near front foot
                ctx.strokeStyle = 'rgba(255,215,150,0.75)';
                ctx.lineWidth = 1.5;
                ctx.beginPath(); ctx.moveTo(rHx, rHy); ctx.lineTo(stride + 4, FY + 1); ctx.stroke();
                ctx.strokeStyle = '#fff'; ctx.lineWidth = 2;
            }

            ctx.restore();
        }
    };

    const resetHikers = () => {
        hikers = Array.from({ length: 4 }, (_, i) => ({
            id: i,
            x: -80 - i * 60,
            speed: 0.18 + (i * 0.012), // slow walk: ~5-10 s to summit
            cycle: i * 1.4,            // phase offset so they animate differently
            isJumping: false, jumpProgress: 0,
            isWaving: false, reached: false,
            summitX: null              // locked x position once they reach the top
        }));
        flagPlantTime = null;
    };

    const drawFlag = (x, y, waving) => {
        const time = Date.now() * 0.005;
        const poleH = 45;

        // Pole
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 2.5;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(x, y - poleH);
        ctx.stroke();

        // Flag body — drawn as a wavy filled shape
        const flagW = 22;
        const flagH = 13;
        const fy = y - poleH;
        const wave = waving ? Math.sin(time * 3) * 4 : 0;

        ctx.beginPath();
        ctx.moveTo(x, fy);
        // Top edge
        ctx.bezierCurveTo(
            x + flagW * 0.4, fy + wave * 0.5,
            x + flagW * 0.7, fy - wave * 0.5,
            x + flagW, fy + wave
        );
        // Right edge
        ctx.lineTo(x + flagW, fy + flagH + wave);
        // Bottom edge
        ctx.bezierCurveTo(
            x + flagW * 0.7, fy + flagH - wave * 0.5,
            x + flagW * 0.4, fy + flagH + wave * 0.5,
            x, fy + flagH
        );
        ctx.closePath();

        // Opacity fades in from 0 after flag is planted
        const age = flagPlantTime ? (Date.now() - flagPlantTime) / 600 : 1;
        const alpha = Math.min(1, age);
        ctx.fillStyle = `rgba(255, 80, 80, ${alpha})`;
        ctx.fill();

        // White stripe detail
        ctx.strokeStyle = `rgba(255, 255, 255, ${alpha * 0.6})`;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(x + 2, fy + flagH * 0.45);
        ctx.bezierCurveTo(
            x + flagW * 0.4, fy + flagH * 0.45 + wave * 0.4,
            x + flagW * 0.7, fy + flagH * 0.45 - wave * 0.4,
            x + flagW - 2, fy + flagH * 0.45 + wave
        );
        ctx.stroke();
    };

    const update = () => {
        if (isNight && themeProgress < 1) themeProgress = Math.min(1, themeProgress + 0.008);
        else if (!isNight && themeProgress > 0) themeProgress = Math.max(0, themeProgress - 0.008);

        const theme = getCurrentTheme();
        ctx.clearRect(0, 0, width, height);
        drawSky(theme);
        drawMountains(theme);
        drawEnvironment(theme);

        const peak = getPeakPoint();
        const peakX = peak.x;
        const peakY = peak.y;

        hikers.forEach(h => {
            const dist = Math.sqrt((h.x - mouse.x)**2 + (h.y - mouse.y)**2);
            h.isWaving = dist < 130;
            if (h.isJumping) {
                h.jumpProgress += 0.035;
                if (h.jumpProgress >= 1) { h.isJumping = false; h.jumpProgress = 0; }
            }
            if (h.x < peakX) {
                if (!h.isWaving) h.x += h.speed;
                h.y = getYAtX(h.x);
            } else {
                // Lock each hiker's summit X the first time they arrive
                if (h.summitX === null) {
                    h.summitX = peakX + (h.id * 26 - 39); // spread: -39, -13, +13, +39
                }
                h.x = h.summitX;
                h.y = peakY;
                if (!flagPlantTime) flagPlantTime = Date.now();
            }
            drawHiker(h);
        });

        if (flagPlantTime) {
            drawFlag(peakX + 5, peakY, true);
            if (Date.now() - flagPlantTime > 15000) resetHikers();
        } else {
            ctx.lineWidth = 2.5; ctx.strokeStyle = '#fff';
            ctx.beginPath(); ctx.moveTo(peakX + 5, peakY); ctx.lineTo(peakX + 5, peakY - 40); ctx.stroke();
        }

        requestAnimationFrame(update);
    };

    const interact = (ex, ey) => {
        const rect = canvas.getBoundingClientRect();
        const ix = ex - rect.left, iy = ey - rect.top;
        if (Math.sqrt((ix - width * 0.85)**2 + (iy - height * 0.18)**2) < 60) {
            isNight = !isNight;
            document.body.dataset.theme = isNight ? 'dark' : 'light';
            return;
        }
        hikers.forEach(h => {
            if (Math.sqrt((h.x - ix)**2 + (h.y - iy)**2) < 150 && !h.isJumping) {
                h.isJumping = true; h.jumpProgress = 0;
            }
        });
    };

    canvas.addEventListener('mousemove', (e) => {
        const r = canvas.getBoundingClientRect();
        mouse.x = e.clientX - r.left; mouse.y = e.clientY - r.top;
    });
    canvas.addEventListener('click', (e) => interact(e.clientX, e.clientY));
    canvas.addEventListener('touchstart', (e) => interact(e.touches[0].clientX, e.touches[0].clientY), { passive: true });
    window.addEventListener('resize', resize);
    resize(); update();
};

initHeroCanvas();

/* ---------------------------------------------------------
   Remaining Site Logic (Preserved)
--------------------------------------------------------- */

// Initialize Lucide icons
lucide.createIcons();

const throttle = (func, limit) => {
    let lastFunc, lastRan;
    return function() {
        const context = this, args = arguments;
        if (!lastRan) { func.apply(context, args); lastRan = Date.now(); }
        else {
            clearTimeout(lastFunc);
            lastFunc = setTimeout(() => {
                if ((Date.now() - lastRan) >= limit) { func.apply(context, args); lastRan = Date.now(); }
            }, limit - (Date.now() - lastRan));
        }
    }
}

const navbar = document.getElementById('navbar');
window.addEventListener('scroll', throttle(() => {
    if (window.scrollY > 50) navbar.classList.add('scrolled');
    else navbar.classList.remove('scrolled');
}, 50));

document.querySelectorAll('a[href*="#"]').forEach(anchor => {
    anchor.addEventListener('click', function (e) {
        const url = new URL(this.href, window.location.origin);
        if (url.pathname === window.location.pathname && url.hash !== '' && url.hash !== '#') {
            e.preventDefault();
            const targetElement = document.querySelector(url.hash);
            if (targetElement) {
                targetElement.scrollIntoView({ behavior: 'smooth', block: 'start' });
                history.pushState(null, null, url.hash);
            }
        }
    });
});

const mobileToggle = document.getElementById('mobile-toggle');
const mobileClose = document.getElementById('mobile-close');
const mobileMenu = document.getElementById('mobile-menu');
const mobileOverlay = document.getElementById('mobile-overlay');
const toggleMenu = () => {
    mobileMenu.classList.toggle('active');
    mobileOverlay.classList.toggle('active');
    document.body.style.overflow = mobileMenu.classList.contains('active') ? 'hidden' : '';
};
if (mobileToggle) mobileToggle.addEventListener('click', toggleMenu);
if (mobileClose) mobileClose.addEventListener('click', toggleMenu);
if (mobileOverlay) mobileOverlay.addEventListener('click', toggleMenu);
document.querySelectorAll('.mobile-nav-links a').forEach(link => {
    link.addEventListener('click', () => { if (mobileMenu.classList.contains('active')) toggleMenu(); });
});

const revealOptions = { threshold: 0.15, rootMargin: '0px 0px -50px 0px' };
const revealObserver = new IntersectionObserver((entries, observer) => {
    entries.forEach(entry => {
        if (entry.isIntersecting) { entry.target.classList.add('active'); observer.unobserve(entry.target); }
    });
}, revealOptions);
document.querySelectorAll('.reveal').forEach(el => revealObserver.observe(el));

document.querySelectorAll('.card').forEach(card => {
    card.addEventListener('mousemove', (e) => {
        const rect = card.getBoundingClientRect();
        const x = ((e.clientX - rect.left) / rect.width) * 100;
        const y = ((e.clientY - rect.top) / rect.height) * 100;
        card.style.setProperty('--glow-x', `${x}%`);
        card.style.setProperty('--glow-y', `${y}%`);
        const centerX = rect.left + rect.width / 2;
        const centerY = rect.top + rect.height / 2;
        const rotateX = (centerY - e.clientY) / 20;
        const rotateY = (e.clientX - centerX) / 20;
        card.style.transform = `perspective(1000px) rotateX(${rotateX}deg) rotateY(${rotateY}deg) translateY(-8px)`;
    });
    card.addEventListener('mouseleave', () => {
        card.style.transform = `perspective(1000px) rotateX(0deg) rotateY(0deg) translateY(0)`;
    });
});

document.querySelectorAll('.btn-primary, .btn-secondary').forEach(btn => {
    btn.addEventListener('mousemove', (e) => {
        const rect = btn.getBoundingClientRect();
        const x = e.clientX - rect.left - rect.width / 2;
        const y = e.clientY - rect.top - rect.height / 2;
        btn.style.transform = `translate(${x * 0.3}px, ${y * 0.3}px)`;
    });
    btn.addEventListener('mouseleave', () => { btn.style.transform = `translate(0, 0)`; });
});

const follower = document.getElementById('mouse-follower');
if (follower) {
    window.addEventListener('mousemove', (e) => {
        requestAnimationFrame(() => {
            follower.style.transform = `translate3d(${e.clientX - 15}px, ${e.clientY - 15}px, 0)`;
            follower.style.opacity = '1';
        });
    });
    document.addEventListener('mouseleave', () => { follower.style.opacity = '0'; });
}

const adventureGrid = document.getElementById('adventure-grid');
const scrollPrev = document.getElementById('scroll-prev');
const scrollNext = document.getElementById('scroll-next');
if (adventureGrid && scrollPrev && scrollNext) {
    const scrollAmount = 350;
    scrollPrev.addEventListener('click', () => { adventureGrid.scrollBy({ left: -scrollAmount, behavior: 'smooth' }); });
    scrollNext.addEventListener('click', () => { adventureGrid.scrollBy({ left: scrollAmount, behavior: 'smooth' }); });
    const toggleButtons = () => {
        const isAtStart = adventureGrid.scrollLeft <= 0;
        const isAtEnd = adventureGrid.scrollLeft + adventureGrid.clientWidth >= adventureGrid.scrollWidth - 10;
        scrollPrev.style.opacity = isAtStart ? '0.3' : '1';
        scrollPrev.style.pointerEvents = isAtStart ? 'none' : 'auto';
        scrollNext.style.opacity = isAtEnd ? '0.3' : '1';
        scrollNext.style.pointerEvents = isAtEnd ? 'none' : 'auto';
    };
    adventureGrid.addEventListener('scroll', throttle(toggleButtons, 100));
    window.addEventListener('resize', throttle(toggleButtons, 100));
    setTimeout(toggleButtons, 100);
}

