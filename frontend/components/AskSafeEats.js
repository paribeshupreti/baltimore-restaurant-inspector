import Link from 'next/link';
import { useState } from 'react';
import { Sparkles, Send, ArrowRight, X, CheckCircle } from 'lucide-react';

const EXAMPLES = [
  "Is Amicci's safe to eat at?",
  'Cleanest spot in Canton?',
  'Clavel or Cinghiale?',
];

export default function AskSafeEats({ darkMode, onRequestRestaurant, requestedNames = [] }) {
  const [question, setQuestion] = useState('');
  const [answer, setAnswer] = useState(null);
  const [links, setLinks] = useState([]);
  const [requestName, setRequestName] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const t = {
    card: darkMode ? 'bg-slate-800 border-slate-700' : 'bg-white border-slate-300',
    input: darkMode ? 'bg-slate-900 border-slate-600 text-slate-50' : 'bg-white border-slate-300 text-slate-900',
    muted: darkMode ? 'text-slate-400' : 'text-slate-600',
    faint: darkMode ? 'text-slate-500' : 'text-slate-400',
    chip: darkMode ? 'bg-slate-700 hover:bg-slate-600 text-slate-200' : 'bg-slate-100 hover:bg-slate-200 text-slate-700',
    answer: darkMode ? 'bg-slate-900/60 border-slate-700' : 'bg-slate-50 border-slate-200',
  };

  const ask = async (q) => {
    const text = (q ?? question).trim();
    if (!text || loading) return;
    setQuestion(text);
    setLoading(true);
    setError('');
    setAnswer(null);
    setLinks([]);
    setRequestName(null);

    try {
      const res = await fetch('/api/ask/', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ question: text }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Something went wrong.');
      setAnswer(data.answer);
      setLinks(data.links || []);
      setRequestName(data.requestSuggestion || null);
      window.umami?.track('ask-safeeats', { question: text });
    } catch (err) {
      setError(err.message || 'Something went wrong. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  const reset = () => {
    setQuestion('');
    setAnswer(null);
    setLinks([]);
    setRequestName(null);
    setError('');
  };

  return (
    <div className={`${t.card} border-2 rounded-xl p-4 sm:p-6 mb-8`}>
      <div className="flex items-center gap-2 mb-1">
        <Sparkles className="w-5 h-5 text-emerald-500" />
        <h2 className="text-lg sm:text-xl font-bold">Ask SafeEats</h2>
      </div>
      <p className={`text-sm ${t.muted} mb-4`}>Ask anything about Baltimore restaurant inspections.</p>

      <form
        onSubmit={(e) => { e.preventDefault(); ask(); }}
        className="flex gap-2"
      >
        <div className="relative flex-1 min-w-0">
        <input
          type="text"
          aria-label="Ask a question about Baltimore restaurant inspections"
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
          placeholder="Is Amicci's safe to eat at?"
          maxLength={300}
          disabled={loading}
          className={`w-full pl-4 pr-10 py-3 ${t.input} border-2 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-400 transition text-base`}
        />
        {(question || answer || error) && !loading && (
          <button
            type="button"
            onClick={reset}
            aria-label="Clear question"
            className={`absolute right-2 top-1/2 -translate-y-1/2 p-1.5 rounded-md ${t.faint} hover:text-slate-500 transition`}
          >
            <X className="w-4 h-4" />
          </button>
        )}
        </div>
        <button
          type="submit"
          aria-label="Ask"
          disabled={loading || !question.trim()}
          className={`flex items-center gap-2 px-4 sm:px-5 py-3 ${darkMode ? 'bg-emerald-700 hover:bg-emerald-600' : 'bg-emerald-600 hover:bg-emerald-700'} text-white rounded-lg font-semibold transition flex-shrink-0 ${loading || !question.trim() ? 'opacity-50 cursor-not-allowed' : ''}`}
        >
          {loading ? (
            <>
              <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin"></div>
              <span className="hidden sm:inline">Thinking…</span>
            </>
          ) : (
            <>
              <Send className="w-4 h-4" />
              <span className="hidden sm:inline">Ask</span>
            </>
          )}
        </button>
      </form>

      {!answer && !loading && !error && (
        <div className="flex flex-wrap items-center gap-2 mt-3">
          <span className={`text-xs ${t.faint}`}>Try:</span>
          {EXAMPLES.map((ex) => (
            <button
              key={ex}
              type="button"
              onClick={() => ask(ex)}
              className={`text-xs px-3 py-1.5 rounded-full transition ${t.chip}`}
            >
              {ex}
            </button>
          ))}
        </div>
      )}

      {error && (
        <p role="alert" className="mt-4 text-sm text-red-600">{error}</p>
      )}

      {answer && (
        <div aria-live="polite" className={`mt-4 border rounded-lg p-4 ${t.answer}`}>
          <p className="text-sm sm:text-base leading-relaxed whitespace-pre-wrap">{answer}</p>
          {links.length > 0 && (
            <div className="flex flex-wrap gap-x-4 gap-y-1 mt-3">
              {links.map((l) => (
                <Link key={l.url} href={l.url} className="text-sm font-medium text-emerald-600 hover:underline inline-flex items-center gap-1">
                  View {l.name} report <ArrowRight className="w-3.5 h-3.5" />
                </Link>
              ))}
            </div>
          )}
          {requestName && onRequestRestaurant && (requestedNames.includes(requestName.toLowerCase()) ? (
            <p className="mt-3 flex items-center gap-2 text-sm font-medium text-emerald-600">
              <CheckCircle className="w-4 h-4" />
              Requested. We'll add it in a future update.
            </p>
          ) : (
            <button
              type="button"
              onClick={() => onRequestRestaurant(requestName)}
              className={`mt-3 flex items-center gap-2 px-4 py-2.5 ${darkMode ? 'bg-emerald-700 hover:bg-emerald-600' : 'bg-emerald-600 hover:bg-emerald-700'} text-white rounded-lg font-medium transition text-sm`}
            >
              <Send className="w-4 h-4" />
              Request to add {requestName}
            </button>
          ))}
          <p className={`text-xs ${t.faint} mt-3`}>AI-generated from city inspection data. May contain mistakes.</p>
        </div>
      )}
    </div>
  );
}
