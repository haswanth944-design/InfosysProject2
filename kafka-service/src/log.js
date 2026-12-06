const ts = () => new Date().toISOString().slice(11, 23);
export const makeLog = tag => ({
  info: m => console.log(`${ts()} [${tag}] ${m}`),
  warn: m => console.warn(`${ts()} [${tag}] WARN  ${m}`),
  error: m => console.error(`${ts()} [${tag}] ERROR ${m}`),
});
