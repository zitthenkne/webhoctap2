import { usableLocalQuiz, fetchQuizFull } from '../quiz-fresh.js';

const cache = new Map();
const inFlight = new Map();
const queue = [];
const listeners = new Set();
let active = 0;
const MAX_CONCURRENT = 6;

function notifyListeners() {
    for (const fn of listeners) {
        try { fn(); } catch (e) { /* listener failure must not affect caching */ }
    }
}

function pump() {
    while (active < MAX_CONCURRENT && queue.length) {
        const job = queue.shift();
        active++;
        (async () => {
            try {
                const local = await usableLocalQuiz(job.id);
                const questions = local?.questions || (await fetchQuizFull(job.id))?.data?.questions || [];
                if (Array.isArray(questions) && questions.length) cache.set(job.id, questions);
                job.resolve(Array.isArray(questions) ? questions : []);
            } catch (e) {
                job.resolve([]);
            } finally {
                active--;
                inFlight.delete(job.id);
                notifyListeners();
                pump();
            }
        })();
    }
}

export function prefetchSets(ids) {
    return Promise.all([...new Set(ids || [])].map(id => {
        if (cache.has(id)) return Promise.resolve();
        return getSetQuestions(id).then(() => undefined);
    })).then(() => undefined).catch(() => undefined);
}

export function getSetQuestions(id) {
    if (cache.has(id)) return Promise.resolve(cache.get(id));
    if (inFlight.has(id)) return inFlight.get(id);
    let resolve;
    const promise = new Promise(r => { resolve = r; });
    inFlight.set(id, promise);
    queue.push({ id, resolve });
    pump();
    return promise;
}

export function cachedQuestions(id) {
    return cache.get(id) ?? null;
}

export function loadingIds() {
    return new Set(inFlight.keys());
}

export function onCacheChange(fn) {
    listeners.add(fn);
    return () => listeners.delete(fn);
}

export function invalidateSet(id) {
    cache.delete(id);
}
