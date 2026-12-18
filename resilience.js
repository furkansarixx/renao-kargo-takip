// Only idempotent catalog and order reads may be retried.
const read = async (url, options = {}) => {
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const response = await fetch(url, { ...options, signal: AbortSignal.timeout(4000) });
      if (attempt || ![502,503,504].includes(response.status)) return response;
      await response.body?.cancel();
    } catch (error) {
      if (attempt) throw error;
    }
    await new Promise(resolve => setTimeout(resolve, 150));
  }
};

const catalogCache = (loader, max, clock = Date.now) => {
  const entries = new Map(), pending = new Map();
  return async (key) => {
    const hit = entries.get(key);
    if (hit && clock() - hit.time < 300000) return hit.value;
    if (pending.has(key)) return pending.get(key);
    const work = Promise.resolve().then(() => loader(key)).then(value => {
      if (value?.length) {
        entries.delete(key);
        if (entries.size >= max) entries.delete(entries.keys().next().value);
        entries.set(key, { time: clock(), value });
      } else entries.delete(key);
      return value;
    }).catch(error => {
      if (hit && clock() - hit.time < 3600000) return hit.value;
      throw error;
    }).finally(() => pending.delete(key));
    pending.set(key, work);
    return work;
  };
};
module.exports = { read, catalogCache };
