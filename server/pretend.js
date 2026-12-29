// Stands in for Gemini in tests, so they cost nothing and always say the same. It never runs outside the emulators.
export function pretend({ wait = [200, 900], fails = 0 } = {}) {
  let n = 0;
  const model = async ({ contents }) => {
    model.calls = (model.calls ?? 0) + 1; model.now = (model.now ?? 0) + 1; model.most = Math.max(model.most ?? 0, model.now);
    try {
      await new Promise((r) => setTimeout(r, wait[0] + Math.random() * (wait[1] - wait[0])));
      if (fails && ++n % Math.round(1 / fails) === 0) throw new Error('pretend: the model is down');
      const last = contents.at(-1).parts, back = last.find((p) => p.functionResponse), words = last.map((p) => p.text ?? '').join(' ');
      if (back) return [{ text: String(back.functionResponse.response.result) }];
      const call = (name, args = {}) => [{ functionCall: { name, args } }];
      if (/person|manager/i.test(words)) return call('ask_team', { reason: 'Wants a person' });
      if (/ready/i.test(words)) return call('my_jobs');
      if (/membership/i.test(words)) return call('my_membership');
      if (/collect (\d{4}-\d\d-\d\d)/.test(words)) return call('ask_for_job', { what: 'Two bags', day: /collect (\S+)/.exec(words)[1], address: '1 Test Road' });
      if (/made up|From the system/i.test(words)) return [{ text: 'It costs $987.' }];
      return [{ text: `You said: ${words}`.replace(/\$/g, '') }];
    } finally { model.now--; }
  };
  model.read = async () => ({ name: 'Pretend', items: [] });
  return model;
}
