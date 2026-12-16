// Kiểm tra bố cục thật bằng Playwright có sẵn. Khi không cài trong repo, đặt PLAYWRIGHT_MODULE
// trỏ tới package Playwright và ANNOTATION_BROWSER_PATH trỏ tới Chrome / Edge executable.
// --touch-only: chỉ chạy hồi quy lưu ghi chú khi chuyển câu trên cảm ứng.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';

const playwright = createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE || 'playwright');
const browserType = playwright[process.env.ANNOTATION_BROWSER || 'chromium'];
const source = (await readFile(new URL('../page/quiz-annotations.js', import.meta.url), 'utf8'))
    .replace(/^import .*;\r?$/gm, '').replace(/^export /gm, '');
const css = (await readFile(new URL('../md-chung.css', import.meta.url), 'utf8')) + (await readFile(new URL('../quiz-stationery.css', import.meta.url), 'utf8'));
const mdSource = (await readFile(new URL('../page/quiz-note-md.js', import.meta.url), 'utf8')).replace(/^export /gm, '');
const notesSource = await readFile(new URL('../page/quiz-notes-panel.js', import.meta.url), 'utf8');
const noteTags = notesSource.slice(notesSource.indexOf('export const NOTE_TAGS'), notesSource.indexOf('// Một ghi chú → HTML')).replace(/^export /gm, '');
const stub = `const state={questions:[{question:'fixture'}],currentIndex:0,quizData:{id:'test'}};
const studyKeys=()=>({annot:'test-annotations',annotDel:'test-del'}),pushStudyToCloud=()=>{};
const noteTextHtml=v=>v.replaceAll('<','&lt;');
const noteCount=()=>0,syncQuizNavPanel=()=>{},showQuestion=()=>{};` + noteTags + mdSource;
const toastStub = `const showToast=(...args)=>(window.annotationErrors ||= []).push(args);`;
const phrase = (id, text, note, grp) => `<span class="quiz-annot annot-note" data-annot-id="${id}" data-note="${note}"${grp ? ` data-annot-grp="${grp}"` : ''}>${text}</span>`;
const balancedNote = 'cái này dùng để hạ huyết áp nhưng vô tình làm lượng máu đến bánh nhau giảm -> nếu dùng thì dùng loại uống phóng thích nhanh để hạ áp từ từ kiểm soát được tốc độ';
const fixtures = {
    inlineArrow: `Tiền căn sản khoa: 1 lần ${phrase('surgery', 'mổ lấy thai', '⭐ nhưng mà vết mổ kiểu gì (ngang, dọc, T?)')} vì ngôi ngang, cách đây ${phrase('years', '4 năm', 'hơn mốc 18–24 tháng')} tại bệnh viện Từ Dũ.`,
    adjacent: `Nhau bong tự nhiên kiểu ${phrase('a', 'Duncan', 'bong từ rìa vào trung tâm')}, kèm mất máu ${phrase('b', '500 mL', 'mất trên 500 là tính là BHSS rồi')}. ${phrase('c', 'Tử cung gò kém', 'đờ tử cung')} sau sổ nhau.`,
    dense: 'Một đoạn ' + ['rất', 'nhiều', 'cụm', 'từ', 'gần nhau'].map((text, i) => phrase('d' + i, text, 'Ghi chú số ' + i + ' có nhiều chữ để thử bố cục')).join(' ') + ' trong một đoạn dài để theo dõi xuống dòng.',
    multiline: 'Đây là <strong>nội dung ' + phrase('m', 'cụm từ rất dài trải qua nhiều dòng trên điện thoại và chứa <em>định dạng lồng nhau</em> bên trong để kiểm tra', 'Nhớ xem toàn bộ cụm từ') + ' cách đặt ghi chú</strong> sau khi đổi kích thước màn hình.',
    table: '<table style="width:100%;table-layout:fixed"><tr><td>' + phrase('t1', 'Một cụm từ', 'Diễn giải thứ nhất') + ' trong ô một</td><td>' + phrase('t2', 'Một cụm khác', 'Diễn giải thứ hai') + ' trong ô hai</td></tr></table>',
    // Ảnh người dùng 2026-11-03: bảng tự co (cột đầu hẹp, ô đầu dính mép trái), mỗi cột một ghi chú dài -> từng tràn ô, đè lên nhau
    tableAuto: '<table class="cute-table"><tbody><tr><td style="position:sticky;left:0;z-index:1;background:#fff">' + phrase('ta1', 'Ngày 06/10', '3 tuần 2 ngày -> chưa có hcg + lâm sàng')
        + '</td><td>' + phrase('ta2', 'Beta-hCG (-)', 'thường + 10 ngày sau khi thụ tinh ~ 34-35 ngày tuổi thai ~ 5,5 tuần')
        + ', SA: Nội mạc tử cung 14mm, hai phần phụ không có bất thường.</td></tr><tr><td>Ngày 08/10</td><td>Đau bụng ít, ra huyết.</td></tr></tbody></table>',
    markdown: 'Bệnh nhân ' + phrase('md', 'đau hạ vị', '**Nhớ:** loại trừ thai ngoài -> làm *β-hCG*\n- siêu âm ==ngả âm đạo==\n- theo dõi ↑ ↓') + ' từ sáng.',
    group: 'Mẹ ' + phrase('g1', 'sốt 39°C', 'nhiễm trùng ối?', 'gA') + ', tim thai ' + phrase('g2', '180 l/p', 'nhiễm trùng ối?', 'gA') + ', ối ' + phrase('g3', 'hôi', 'nhiễm trùng ối?', 'gA') + '.'
};
fixtures.hardBreak = fixtures.inlineArrow + '<br>hậu phẫu ổn, bé hiện khỏe.';
fixtures.upperFallback = 'Hai cụm ' + phrase('upper1', 'A', 'Ghi chú thứ nhất khá dài và cần bám sát cụm từ') + ' '
    + phrase('upper2', 'B', 'Ghi chú thứ hai khá dài và cần bám sát cụm từ') + ' đứng rất gần nhau trên cùng một dòng.';
fixtures.balancedLines = 'Sáng nay: Huyết áp đột ngột tăng, kèm nhức đầu nhiều. Nhân viên y tế<br>cho thêm '
    + phrase('balanced', 'Nifedipine ngậm dưới lưỡi', balancedNote) + '.';
fixtures.manualBreak = phrase('manual', 'Cụm từ', 'Dòng ngắn.\nDòng dài hơn được giữ nguyên.');
const fixtureHtml = `<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><style>${css}
body{margin:0;padding:18px;font:600 20px/1.8 sans-serif}#quizSection{max-width:1200px;margin:auto}</style>
<body class="qz-notes-inline"><div id="quizSection"><div data-annot="q"></div></div><div id="annot-toolbar" hidden></div></body>`;
const browser = await browserType.launch(process.env.ANNOTATION_BROWSER_PATH
    ? { executablePath: process.env.ANNOTATION_BROWSER_PATH, headless: true } : { headless: true });
async function checkLayoutAndColors() {
    const page = await browser.newPage();
    await page.route('http://annotations.test/**', route => route.fulfill({ contentType: 'text/html', body: fixtureHtml }));
    await page.goto('http://annotations.test/');
    await page.addScriptTag({ content: stub + source + '\nwindow.annotationTest={renderNoteLines,clearNoteLines};setupAnnotations();' });
    const load = html => page.evaluate(html => {
        const scope = document.querySelector('[data-annot]');
        scope.innerHTML = html;
        localStorage.setItem('test-annotations', JSON.stringify({ fixture: [...scope.querySelectorAll('[data-annot-id]')].map(sp => ({
            id: sp.dataset.annotId, scope: 'q', type: 'note', text: sp.textContent, note: sp.dataset.note, ...(sp.dataset.annotGrp ? { grp: sp.dataset.annotGrp } : {})
        })) }));
        annotationTest.renderNoteLines(document.getElementById('quizSection'));
    }, html);
    const inspect = () => page.evaluate(() => {
        const overlap = (a, b) => Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1;
        const scope = document.querySelector('[data-annot]'), original = scope.textContent;
        const rows = [...scope.querySelectorAll('.an-line')], boxes = rows.map(r => r.getBoundingClientRect());
        const walker = document.createTreeWalker(scope, NodeFilter.SHOW_TEXT), textBoxes = [];
        let node;
        while ((node = walker.nextNode())) {
            if (!node.nodeValue.trim()) continue;
            const range = document.createRange(); range.selectNodeContents(node);
            textBoxes.push(...range.getClientRects());
        }
        const collisions = boxes.some((a, i) => boxes.slice(i + 1).some(b => overlap(a, b)));
        const textOverlap = boxes.some(a => textBoxes.some(b => b.width > 1 && overlap(a, b)));
        for (let i = 0; i < 5; i++) annotationTest.renderNoteLines(document.getElementById('quizSection'));
        const directionCorrect = [...scope.querySelectorAll('.an-band')].every(band => {
            const br = band.getBoundingClientRect(), rows = [...band.querySelectorAll('.an-line')];
            return [...band.querySelectorAll('.an-links path[data-points-to="note"]')].every((path, i) => {
                const d = path.getAttribute('d');
                const curve = d.split(' M')[0].match(/-?\d*\.?\d+(?:e[-+]?\d+)?/gi).map(Number);
                const tip = d.match(/ L([^ ]+)/)[1].split(',').map(Number);
                const note = rows[i].getBoundingClientRect(), phrase = [...rows[i]._last.getClientRects()].at(-1);
                const near = (x, y, rect) => x >= rect.left - 6 && x <= rect.right + 6 && y >= rect.top - 6 && y <= rect.bottom + 6;
                return near(curve[0] + br.left, curve[1] + br.top, phrase)
                    && near(curve.at(-2) + br.left, curve.at(-1) + br.top, note)
                    && tip[0] === curve.at(-2) && tip[1] === curve.at(-1);
            });
        });
        const textFollowsArrow = [...scope.querySelectorAll('.an-band')].every(band => {
            const br = band.getBoundingClientRect(), rows = [...band.querySelectorAll('.an-line')];
            return [...band.querySelectorAll('.an-links path[data-points-to="note"]')].every((path, i) => {
                const row = rows[i];
                if (row.classList.contains('is-side')) return true;
                const tip = path.getAttribute('d').match(/ L([^ ]+)/)[1].split(',').map(Number);
                const rr = row.getBoundingClientRect(), style = getComputedStyle(row);
                const edge = row.classList.contains('is-trailing') ? rr.right - parseFloat(style.paddingRight) + 4 : rr.left + parseFloat(style.paddingLeft) - 4;
                return Math.abs(tip[1] + br.top - rr.top - parseFloat(style.lineHeight) / 2) < 1
                    && Math.abs(tip[0] + br.left - edge) < 1;
            });
        });
        return { collisions, textOverlap, overflow: document.documentElement.scrollWidth > innerWidth,
            stable: scope.textContent === original && scope.querySelectorAll('.an-line').length === rows.length,
            directionCorrect, textFollowsArrow, arrows: scope.querySelectorAll('.an-links path[data-points-to="note"]').length, count: rows.length };
    });
    let checks = 0;
    for (const width of [320, 375, 390, 480, 768, 1280]) {
        await page.setViewportSize({ width, height: 900 });
        for (const [name, html] of Object.entries(fixtures)) {
            await load(html);
            const result = await inspect();
            assert.equal(result.collisions, false, `${name}/${width}: ghi chú chồng nhau`);
            assert.equal(result.textOverlap, false, `${name}/${width}: ghi chú đè lên đề`);
            assert.equal(result.overflow, false, `${name}/${width}: tràn màn hình`);
            assert.equal(result.stable, true, `${name}/${width}: reflow đổi chữ / nhân đôi ghi chú`);
            assert.equal(result.arrows, result.count, `${name}/${width}: thiếu mũi tên tới ghi chú`);
            assert.equal(result.directionCorrect, true, `${name}/${width}: đuôi phải ở cụm từ, đầu nhọn phải ở ghi chú`);
            assert.equal(result.textFollowsArrow, true, `${name}/${width}: chữ ghi chú phải ngay sau đầu tên trên cùng hàng`);
            checks++;
        }
    }
    await page.setViewportSize({ width: 1000, height: 900 });
    await load(fixtures.balancedLines);
    const balance = await page.locator('.an-line[data-id="balanced"]').evaluate(row => {
        // Đo từng dòng chữ thật của hàng (nội dung trong shadow DOM); bản thử đặt cạnh, cùng shadow root nên cùng kiểu chữ.
        const root = row.shadowRoot, tx = root.querySelector('.tx');
        const widths = (el) => {
            const lines = new Map(), w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
            let n;
            while ((n = w.nextNode())) for (const word of n.nodeValue.matchAll(/\S+/g)) {
                const range = document.createRange();
                range.setStart(n, word.index); range.setEnd(n, word.index + word[0].length);
                [...range.getClientRects()].forEach(rect => {
                    const y = Math.round(rect.top), old = lines.get(y) || { left: rect.left, right: rect.right };
                    old.left = Math.min(old.left, rect.left); old.right = Math.max(old.right, rect.right); lines.set(y, old);
                });
            }
            return [...lines.values()].map(line => line.right - line.left);
        };
        const probe = tx.cloneNode(true);
        Object.assign(probe.style, { position: 'fixed', left: '-10000px', top: '0', width: tx.clientWidth + 'px', visibility: 'hidden', maxHeight: 'none' });
        root.append(probe);
        const balanced = widths(tx);
        probe.querySelectorAll('div').forEach(d => { d.style.textWrap = 'wrap'; });
        const greedy = widths(probe);
        probe.style.width = '900px';
        probe.innerHTML = noteMdHtml('Dòng ngắn.\nDòng dài hơn được giữ nguyên.'); const manualLines = widths(probe).length;
        probe.innerHTML = noteMdHtml('Ghi chú ngắn'); const shortLines = widths(probe).length;
        probe.remove();
        const band = row.closest('.an-band');
        const coords = band.querySelector('.an-links path').getAttribute('d').split(' M')[0].match(/-?\d*\.?\d+(?:e[-+]?\d+)?/gi).map(Number);
        return { balanced, greedy, arrowShown: tx.textContent.includes('→') && !tx.textContent.includes('->'), manualLines, shortLines,
            rowWidth: row.offsetWidth, bandWidth: band.clientWidth, arrowSpan: Math.abs(coords[0] - coords.at(-2)), side: row.classList.contains('is-side') };
    });
    assert.equal(balance.balanced.length, 2, 'ghi chú dài có hai dòng hiển thị đầy đủ');
    assert.equal(balance.balanced.length, balance.greedy.length, 'cân dòng không tăng số dòng');
    const ratio = widths => Math.min(...widths) / Math.max(...widths);
    assert.ok(ratio(balance.balanced) >= .85, 'hai dòng cân đối: ' + JSON.stringify(balance.balanced));
    assert.ok(ratio(balance.balanced) >= ratio(balance.greedy), 'cân bằng tốt hơn kiểu dồn đầy dòng đầu');
    assert.ok(balance.rowWidth < balance.bandWidth * .9, 'khung thu theo chữ đã cân, để khoảng trống còn lại dùng được: ' + JSON.stringify(balance));
    assert.ok(balance.arrowSpan <= 36, 'ghi chú được đặt lại sát cụm, không kéo bẹt mũi tên vì khung rỗng: ' + balance.arrowSpan);
    assert.equal(balance.side, false, 'ghi chú hai dòng không bị nhét vào khoảng trống cùng dòng nguồn');
    assert.equal(balance.arrowShown, true, 'ký hiệu -> hiện thành →');
    assert.equal(balance.manualLines, 2, 'giữ ngắt dòng người dùng nhập');
    assert.equal(balance.shortLines, 1, 'ghi chú ngắn vẫn nằm trên một dòng');
    assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('test-annotations')).fixture[0].note), balancedNote, 'không đổi nội dung ghi chú đã lưu');
    for (const width of [375, 1280]) {
        await page.setViewportSize({ width, height: 900 });
        await load(fixtures.tableAuto);
        const tbl = await page.evaluate(() => {
            const tr = document.querySelector('tr.an-tr'), table = document.querySelector('table').getBoundingClientRect();
            const rows = [...document.querySelectorAll('.an-line')];
            // cột đầu hẹp, hai cụm sát nhau mà ghi chú dài: một ghi chú dưới dải chung, ghi chú kia lên khoảng trống TRÊN cụm (không đè)
            return { slots: document.querySelectorAll('tr.an-tr').length, inSlot: rows.filter(r => tr && (tr.contains(r) || r.classList.contains('is-above'))).length, rows: rows.length,
                colspan: tr && tr.firstElementChild.colSpan,
                inside: rows.every(r => { const b = r.getBoundingClientRect(); return b.left >= table.left - 1 && b.right <= table.right + 1; }) };
        });
        if (width === 1280) {   // màn hẹp: ô đầu thấp hơn ô bên cạnh -> ghi chú của nó ở ngay trong ô (đúng thiết kế)
            assert.equal(tbl.slots, 1, `bảng/${width}: một dải chung ngay dưới hàng có hai ghi chú`);
            assert.equal(tbl.inSlot, tbl.rows, `bảng/${width}: ghi chú của cả hai cột cùng nằm trong dải chung`);
            assert.equal(tbl.colspan, 2);
        }
        assert.equal(tbl.inside, true, `bảng/${width}: ghi chú không tràn ra ngoài bảng`);
    }
    await page.setViewportSize({ width: 1000, height: 900 });
    await load(fixtures.markdown);
    const md = await page.locator('.an-line[data-id="md"]').evaluate(r => {
        const tx = r.shadowRoot.querySelector('.tx');
        return { b: tx.querySelectorAll('b').length, i: tx.querySelectorAll('i').length, mark: tx.querySelectorAll('mark').length,
            li: tx.querySelectorAll('.li').length, arrow: tx.textContent.includes('→'), visibleLines: Math.round(tx.getBoundingClientRect().height / parseFloat(getComputedStyle(r).lineHeight)) };
    });
    assert.deepEqual({ b: md.b, i: md.i, mark: md.mark, li: md.li, arrow: md.arrow }, { b: 1, i: 1, mark: 1, li: 2, arrow: true }, 'markdown trong hàng ghi chú: ' + JSON.stringify(md));
    assert.ok(md.visibleLines >= 3, 'ghi chú nhiều dòng hiện đủ các dòng (không còn kẹp 2 dòng): ' + md.visibleLines);
    await load(fixtures.group);
    const grp = await page.evaluate(() => ({ rows: document.querySelectorAll('.an-line').length, grp: document.querySelector('.an-line')?.dataset.grp,
        extra: document.querySelectorAll('.an-links path[data-points-to="note-extra"]').length, marks: document.querySelectorAll('[data-gmk]').length }));
    assert.equal(grp.rows, 1, 'ghi chú nhóm chỉ vẽ một hàng');
    assert.equal(grp.grp, 'gA');
    assert.equal(grp.extra + grp.marks, 2, 'hai cụm còn lại của nhóm đều được nối / đánh dấu: ' + JSON.stringify(grp));
    await page.locator('[data-annot-id="g1"]').dispatchEvent('mouseover');
    assert.equal(await page.locator('.is-lit').count(), 4, 'rê vào một cụm: cả 3 cụm + hàng ghi chú cùng sáng');
    await load(fixtures.hardBreak);
    assert.equal(await page.locator('.an-line[data-id="years"]').evaluate(r => r.classList.contains('is-trailing')), false, 'ghi chú ngắn quay phải khi vẫn gần cụm và còn chỗ');
    const spacing = await page.locator('.an-band').evaluate(b => {
        const rows = [...b.querySelectorAll('.an-line')].map(r => r.getBoundingClientRect()).sort((a, b) => a.left - b.left);
        return rows[1].left - rows[0].right;
    });
    const spacingDetails = await page.locator('.an-band').evaluate(b => ({ width: b.clientWidth, rows: [...b.querySelectorAll('.an-line')].map(r => ({
        text: r.dataset.txt, width: r.offsetWidth, natural: r._nat, left: r.getBoundingClientRect().left,
        source: r._last.getBoundingClientRect().toJSON(), trailing: r.classList.contains('is-trailing')
    })) }));
    assert.ok(spacing >= 39, 'ưu tiên đủ khoảng thở giữa hai ghi chú (cho phép làm tròn pixel): ' + spacing + ' ' + JSON.stringify(spacingDetails));
    assert.equal(await page.locator('.an-band').count(), 1, 'hai ghi chú cùng dòng trước BR phải được xếp chung để nhường chỗ');
    assert.equal(await page.locator('.an-links path').evaluateAll(paths => paths.every(path => {
        const coords = path.getAttribute('d').split(' M')[0].match(/-?\d*\.?\d+(?:e[-+]?\d+)?/gi).map(Number);
        return Math.abs(coords[0] - coords.at(-2)) <= 64;
    })), true, 'tận dụng hai mép nối để giữ đường cong ngắn');
    await load(fixtures.upperFallback);
    assert.equal(await page.locator('.an-line.is-above').count(), 1, 'cả hai hướng dưới dòng không bám sát được thì đặt một ghi chú lên trên');
    assert.equal(await page.locator('.an-line:not(.is-above)').count(), 1, 'ghi chú còn lại vẫn sát cụm bên dưới, không thêm tầng thừa');
    assert.equal((await inspect()).textOverlap, false, 'ghi chú phía trên không đè lên dòng nguồn');
    await load(phrase('side', 'Cụm từ', 'Ghi chú ngắn'));
    assert.equal(await page.locator('.an-line').evaluate(r => r.classList.contains('is-side')), true, 'tận dụng khoảng trống ngay cạnh cụm');
    assert.equal(await page.locator('.an-links path').getAttribute('data-shape'), 'side');
    const svgSize = await page.locator('.an-links').evaluate(r => ({ height: r.getBoundingClientRect().height, min: getComputedStyle(r).minHeight, cssHeight: getComputedStyle(r).height }));
    assert.ok(svgSize.height > 0, 'SVG cùng dòng vẫn có viewport để vẽ: ' + JSON.stringify(svgSize));
    await load('Khám trong: Cổ tử cung mở ' + phrase('near', '4 cm', 'chuyển dạ rồi') + ', xóa 70%, ngôi chỏm, độ lọt -2, ối còn. Ước lượng cân thai # 3300 g.');
    assert.equal(await page.locator('.an-line').evaluate(r => r.classList.contains('is-side')), false, 'không đẩy ghi chú xa ra mép phải');
    assert.equal(await page.locator('.an-links path').getAttribute('data-shape'), 'hook');
    await page.locator('.annot-note').click();
    await page.locator('[data-anp="edit"]').click();
    await page.locator('[data-anp="colors"]').click();   // màu nằm trong ngăn mở từ chấm màu ở chân khung
    await page.locator('[data-note-color="#6FD1AE"]').click();
    await page.locator('[data-anp="custom-color"]').click();   // màu tự chọn nằm trong phần mở thêm
    await page.locator('[data-note-field="inkColor"]').fill('#13579b');
    await page.locator('[data-anp="save"]').click();
    assert.equal(await page.locator('.an-line').evaluate(r => r.style.getPropertyValue('--nt-ink')), '#13579b');
    assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('test-annotations')).fixture[0].color), '#6fd1ae');
    await page.locator('.annot-note').click();
    await page.locator('[data-anp="edit"]').click();
    assert.equal(await page.locator('[data-note-field="inkColor"]').inputValue(), '#13579b');
    await page.locator('[data-anp="colors"]').click();   // màu nằm trong ngăn mở từ chấm màu ở chân khung
    await page.locator('[data-anp="auto-color"]').click();
    await page.locator('[data-anp="save"]').click();
    assert.equal(await page.locator('.an-line').evaluate(r => r.style.getPropertyValue('--nt-ink')), '');
    await page.evaluate(() => document.body.classList.remove('qz-notes-inline'));
    await page.waitForFunction(() => !document.querySelector('.an-line'));
    await page.evaluate(() => document.body.classList.add('qz-notes-inline'));
    await page.waitForFunction(() => document.querySelector('.an-links path'));
    await page.setViewportSize({ width: 320, height: 400 });
    await page.evaluate(() => { document.documentElement.classList.add('theme-dark'); window.quizKeyEvents = 0; document.addEventListener('keydown', () => window.quizKeyEvents++); });
    await page.locator('.annot-note').click();
    await page.locator('[data-anp="edit"]').click();
    assert.equal(await page.locator('[data-anp-tag]').count(), 6);
    assert.equal(await page.locator('#annot-note-pop').evaluate(r => r.getBoundingClientRect().bottom <= innerHeight), true, 'khung sửa nằm gọn trên màn hình thấp');
    await page.locator('[data-anp="colors"]').click();   // màu nằm trong ngăn mở từ chấm màu ở chân khung
    await page.locator('[data-anp="custom-color"]').click();
    await page.locator('[data-note-field="inkColor"]').focus();
    await page.keyboard.press('ArrowRight');
    assert.equal(await page.evaluate(() => window.quizKeyEvents), 0, 'chỉnh màu bằng bàn phím không kích hoạt phím tắt quiz');
    await page.locator('#annot-note-pop').evaluate(el => el.remove());
    await page.setViewportSize({ width: 1200, height: 900 });
    await page.addStyleTag({ content: await readFile(new URL('../quiz-min.css', import.meta.url), 'utf8') });
    const colorNotes = key => ['Ghi chú tự động', '⭐ Quan trọng', 'Dễ nhầm với: tình huống khác', 'Hỏi lại: vì sao?'].map((note, i) =>
        phrase(key + i, 'Cụm từ cần ghi nhớ', note) + ' trong nội dung câu hỏi. ').join('');
    const surface = (name, attrs) => `<section data-surface="${name}" ${attrs}>${colorNotes(name)}</section>`;
    await load(surface('paper', 'class="quiz-card"') + surface('case', 'id="clinical-case-panel"')
        + surface('memo', 'class="kb-card kb-memo"') + surface('more', 'class="kb-card kb-more"')
        + surface('reason', 'class="kb-card kb-reason"') + '<div id="answers-container">'
        + ['a', 'b', 'c', 'd', 'picked', 'correct', 'wrong'].map((name, i) => surface(name,
            `class="answer-btn ${['', '', '', '', 'bg-blue-100', 'bg-green-200', 'bg-red-200'][i]}"`)).join('') + '</div>'
        + ['exp-correct', 'exp-wrong-selected', 'exp-wrong-normal'].map(name => surface(name, `class="option-explanation ${name}"`)).join('')
        + surface('custom', '') + '<p><span data-note="Ghi chú của nhóm">Ghi chú tĩnh của nhóm</span></p>');
    await page.evaluate(() => {
        const store = JSON.parse(localStorage.getItem('test-annotations'));
        store.fixture.filter(a => a.id.startsWith('custom')).forEach(a => { a.color = '#aabbcc'; a.inkColor = '#13579b'; });
        localStorage.setItem('test-annotations', JSON.stringify(store));
        annotationTest.renderNoteLines(document.getElementById('quizSection'));
    });
    let colorChecks = 0, minContrast = Infinity;
    for (const minimal of [false, true]) for (const paper of ['plain', 'grid', 'dot', 'lined']) for (const dark of [false, true]) {
        await page.evaluate(({ minimal, paper, dark }) => {
            document.documentElement.classList.toggle('ui-min', minimal);
            document.documentElement.classList.toggle('theme-dark', dark);
            document.documentElement.setAttribute('data-paper', paper);
        }, { minimal, paper, dark });
        await page.waitForTimeout(250); // Chờ transition màu; không gọi lại renderer khi đổi sáng/tối.
        const colors = await page.evaluate(() => {
            // Canvas chuyển cả rgb() và color-mix() đã tính thành pixel sRGB thật.
            const ctx = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
            const pixel = color => { ctx.clearRect(0, 0, 1, 1); ctx.fillStyle = color; ctx.fillRect(0, 0, 1, 1); return [...ctx.getImageData(0, 0, 1, 1).data]; };
            const over = (a, b) => a.slice(0, 3).map((v, i) => v * a[3] / 255 + b[i] * (1 - a[3] / 255));
            const background = el => {
                const layers = [];
                for (let p = el; p; p = p.parentElement) layers.push(pixel(getComputedStyle(p).backgroundColor));
                return layers.reverse().reduce((bg, fg) => over(fg, bg), [255, 255, 255]);
            };
            const luminance = rgb => rgb.map(v => v / 255).map(v => v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4)
                .reduce((sum, v, i) => sum + v * [.2126, .7152, .0722][i], 0);
            const contrast = (a, b) => { const x = luminance(a), y = luminance(b); return (Math.max(x, y) + .05) / (Math.min(x, y) + .05); };
            return [...document.querySelectorAll('.an-band')].flatMap(band => {
                const paths = [...band.querySelectorAll('.an-links path')];
                return [...band.querySelectorAll('.an-line')].map((row, i) => {
                    const bg = background(row), ink = pixel(getComputedStyle(row).color);
                    const path = paths[i], arrow = pixel(getComputedStyle(path).stroke);
                    arrow[3] *= Number(getComputedStyle(path).opacity);
                    return { surface: row.closest('[data-surface]')?.dataset.surface || 'group', id: row.dataset.id,
                        ink: ink.slice(0, 3), arrow: pixel(getComputedStyle(path).stroke).slice(0, 3),
                        textContrast: contrast(over(ink, bg), bg), arrowContrast: contrast(over(arrow, bg), bg),
                        highlight: row._last.style.getPropertyValue('--nt') };
                });
            });
        });
        for (const color of colors) {
            const label = `${minimal ? 'minimal' : 'pastel'}/${paper}/${dark ? 'dark' : 'light'}/${color.surface}/${color.id}`;
            assert.deepEqual(color.arrow, color.ink, label + ': mũi tên phải đổi cùng màu chữ, kể cả nhãn và màu tự chọn');
            if (color.surface === 'custom') {
                assert.deepEqual(color.ink, [19, 87, 155], label + ': giữ chính xác màu tự chọn');
                assert.equal(color.highlight, '#aabbcc', label + ': giữ highlight tự chọn');
            } else {
                assert.ok(color.textContrast >= 4.5, label + ': chữ chưa đủ rõ: ' + color.textContrast);
                assert.ok(color.arrowContrast >= 3, label + ': mũi tên chưa đủ rõ: ' + color.arrowContrast);
                minContrast = Math.min(minContrast, color.textContrast);
            }
            colorChecks++;
        }
    }
    console.log(`PASS: ${checks} bố cục, ${colorChecks} màu ghi chú theo nền/sáng tối/kiểu giấy, tương phản chữ thấp nhất ${minContrast.toFixed(2)}:1, lưu/reset màu, bật/tắt và bàn phím.`);
}
async function checkTouchPersistence() {
    const touchPage = await browser.newPage({ viewport: { width: 768, height: 1024 }, hasTouch: true, isMobile: true });
    await touchPage.route('http://annotations.test/**', route => route.fulfill({ contentType: 'text/html', body: fixtureHtml }));
    const bootTouch = async () => {
        // WebKit không cho nạp fixture HTTP khi offline; chỉ bật mạng để nạp lại HTML giả.
        await touchPage.context().setOffline(false);
        await touchPage.goto('http://annotations.test/');
        await touchPage.addScriptTag({ content: stub + toastStub + source + '\nwindow.annotationTest={openNoteEditor,applyAnnotationsAll,dismissNoteEditor};setupAnnotations();' });
        await touchPage.evaluate(() => {
            const sec = document.getElementById('quizSection');
            const draw = () => {
                sec.innerHTML = '<div data-annot="q">Cụm từ cần nhớ ở câu ' + (state.currentIndex + 1) + '.</div>';
                annotationTest.applyAnnotationsAll();
            };
            const next = document.createElement('button');
            next.id = 'touch-next'; next.textContent = 'Chuyển câu';
            Object.assign(next.style, { position: 'fixed', bottom: '20px', right: '20px' });
            next.onclick = () => { state.currentIndex = 1 - state.currentIndex; draw(); };
            document.body.append(next);
            state.questions.push({ question: 'câu thứ hai' });
            draw();
        });
        await touchPage.context().setOffline(true);
    };
    const openTouch = (ctx = {}) => touchPage.evaluate(ctx => {
        const scopeEl = document.querySelector('[data-annot]');
        annotationTest.openNoteEditor({ mode: 'new', qText: 'fixture', scope: 'q', scopeEl, start: 0, end: 6, text: 'Cụm từ', rect: scopeEl.getBoundingClientRect(), ...ctx });
    }, ctx);
    const storedTouch = () => touchPage.evaluate(() => JSON.parse(localStorage.getItem('test-annotations') || '{}'));
    await bootTouch();
    assert.equal(await touchPage.evaluate(() => navigator.onLine), false, 'toàn bộ thao tác ghi chú phải dùng được khi tắt mạng');
    assert.equal(await touchPage.evaluate(() => matchMedia('(pointer: coarse)').matches), true);
    await openTouch();
    await touchPage.locator('.anp-ta').fill('Ghi chú viết trên iPad dọc');
    await touchPage.locator('[data-anp="colors"]').tap();
    await touchPage.locator('[data-note-color="#FF8FB8"]').tap();
    assert.equal(await touchPage.locator('[data-note-color="#FF8FB8"]').getAttribute('aria-pressed'), 'true', 'đổi màu không phụ thuộc Firebase');
    await touchPage.locator('[data-anp="save"]').tap();
    assert.equal((await storedTouch()).fixture?.[0]?.color, '#ff8fb8', 'bấm Lưu phải cất màu ngay trên máy khi offline');
    await touchPage.locator('#touch-next').tap();
    assert.equal((await storedTouch()).fixture?.[0]?.note, 'Ghi chú viết trên iPad dọc', 'chạm chuyển câu phải lưu phần đang viết');
    assert.equal(await touchPage.locator('#annot-note-pop').count(), 0);
    await touchPage.locator('#touch-next').tap();
    assert.equal(await touchPage.locator('.annot-note').getAttribute('data-note'), 'Ghi chú viết trên iPad dọc', 'quay lại câu phải khôi phục ghi chú');
    await touchPage.locator('.annot-note').tap();
    await touchPage.locator('[data-anp="edit"]').tap();
    await touchPage.locator('.anp-ta').fill('Nội dung đã sửa');
    await touchPage.locator('[data-anp="colors"]').tap();
    await touchPage.locator('[data-note-color="#6FD1AE"]').tap();
    await touchPage.locator('#touch-next').tap();
    const edited = (await storedTouch()).fixture;
    assert.equal(edited.length, 1, 'sửa ghi chú không tạo bản trùng');
    assert.equal(edited[0].note, 'Nội dung đã sửa');
    assert.equal(edited[0].color, '#6fd1ae');
    await bootTouch();
    assert.equal(await touchPage.locator('.annot-note').getAttribute('data-note'), 'Nội dung đã sửa', 'tải lại trang vẫn giữ ghi chú');
    await touchPage.locator('.annot-note').tap();
    await touchPage.locator('[data-anp="edit"]').tap();
    await touchPage.locator('.anp-ta').fill('Phần sửa đã hủy');
    await touchPage.locator('[data-anp="cancel"]').tap();
    assert.equal((await storedTouch()).fixture[0].note, 'Nội dung đã sửa', 'Hủy phải bỏ phần sửa');
    await touchPage.evaluate(() => { document.querySelector('[data-annot="q"]').textContent = 'Cụm từ khác.'; });
    await openTouch();
    await touchPage.locator('.anp-ta').fill('   ');
    await touchPage.locator('#touch-next').tap();
    assert.equal((await storedTouch()).fixture.length, 1, 'chạm ngoài ô rỗng không tạo hoặc xóa ghi chú');
    await touchPage.evaluate(() => {
        state.questions.forEach(q => q.caseId = 'shared');
        document.getElementById('quizSection').innerHTML = '<div data-annot="case">Cụm từ dùng chung trong ca.</div>';
    });
    await openTouch({ qText: 'case:shared', scope: 'case' });
    await touchPage.locator('.anp-ta').fill('Ghi chú của ca dùng chung');
    await touchPage.locator('[data-anp="save"]').tap();
    await touchPage.locator('#touch-next').tap();
    await touchPage.evaluate(() => {
        document.getElementById('quizSection').innerHTML = '<div data-annot="case">Cụm từ dùng chung trong ca.</div>';
        annotationTest.applyAnnotationsAll();
    });
    assert.equal(await touchPage.locator('.annot-note').getAttribute('data-note'), 'Ghi chú của ca dùng chung', 'câu con khác vẫn đọc được ghi chú cùng ca');
    await touchPage.locator('.an-line[data-id]').tap();
    await touchPage.locator('[data-anp="edit"]').tap();
    await touchPage.locator('.anp-ta').fill('Phần sửa còn mở khi đổi câu');
    await touchPage.evaluate(() => {
        state.currentIndex = 1 - state.currentIndex;
        document.getElementById('quizSection').innerHTML = '';
        annotationTest.dismissNoteEditor(); // đổi câu từ mã: không có touchstart / mousedown
    });
    assert.equal((await storedTouch())['case:shared'][0].note, 'Phần sửa còn mở khi đổi câu', 'lưu theo ngữ cảnh cũ kể cả khi DOM đã bị thay');
    assert.equal((await storedTouch())['case:shared'].length, 1);
    assert.equal(await touchPage.locator('#annot-note-pop').count(), 0);
    const beforeFailure = await storedTouch();
    await touchPage.evaluate(() => {
        state.questions[state.currentIndex].question = 'quota-fixture';
        document.getElementById('quizSection').innerHTML = '<div data-annot="q">Cụm từ khi bộ nhớ đầy.</div>';
        window.originalSetItem = Storage.prototype.setItem;
        Storage.prototype.setItem = function(key, value) {
            if (key === 'test-annotations') throw new DOMException('Storage full', 'QuotaExceededError');
            return originalSetItem.call(this, key, value);
        };
    });
    await openTouch({ qText: 'quota-fixture' });
    await touchPage.locator('.anp-ta').fill('Ghi chú phải giữ lại khi lưu lỗi');
    await touchPage.locator('[data-anp="colors"]').tap();
    await touchPage.locator('[data-note-color="#7EC0EE"]').tap();
    await touchPage.locator('[data-anp="save"]').tap();
    assert.equal(await touchPage.locator('.anp-ta').inputValue(), 'Ghi chú phải giữ lại khi lưu lỗi', 'lưu lỗi phải giữ ô nhập');
    assert.deepEqual(await storedTouch(), beforeFailure, 'lưu lỗi không sửa dữ liệu cũ');
    assert.equal(await touchPage.locator('.annot-note').count(), 0, 'không vẽ ghi chú như thể đã lưu thành công');
    assert.match(await touchPage.evaluate(() => annotationErrors.at(-1)[0]), /Chưa lưu được ghi chú trên máy/);
    await touchPage.locator('#touch-next').tap();
    assert.equal(await touchPage.locator('.anp-ta').inputValue(), 'Ghi chú phải giữ lại khi lưu lỗi', 'đổi câu sau lỗi vẫn giữ bản đang viết');
    await touchPage.evaluate(() => { Storage.prototype.setItem = originalSetItem; });
    await touchPage.locator('[data-anp="save"]').tap();
    assert.equal((await storedTouch())['quota-fixture'][0].note, 'Ghi chú phải giữ lại khi lưu lỗi');
    assert.equal((await storedTouch())['quota-fixture'][0].color, '#7ec0ee');
    assert.equal(await touchPage.locator('#annot-note-pop').count(), 0);
    await touchPage.close();
    console.log('PASS: ghi chú/màu trên iPad dọc khi offline; chuyển câu, tải lại, ca dùng chung; giữ bản đang viết và thử lưu lại khi bộ nhớ đầy.');
}
try {
    await checkTouchPersistence();
    if (!process.argv.includes('--touch-only')) await checkLayoutAndColors();
} finally {
    await browser.close();
}
