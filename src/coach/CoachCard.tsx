import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { GraduationCap, Play, RotateCcw, Volume2, VolumeX, X } from 'lucide-react';
import type { GameAnalysisResult } from '../types/chess';
import { coachMove, type Language } from './advice';
import { chip, primary, Practice } from './Practice';

export function useCoachLanguage() {
  const [lang, set] = useState<Language>(() => {
    try {
      return localStorage.getItem('coach-language') === 'hi' ? 'hi' : 'en';
    } catch {
      return 'en';
    }
  });
  const toggle = () => {
    const next = lang === 'hi' ? 'en' : 'hi';
    set(next);
    try {
      localStorage.setItem('coach-language', next);
    } catch {
      /* session only */
    }
  };
  return {
    lang,
    switcher: (
      <button className={chip} onClick={toggle} aria-label="Switch coach language">
        {lang === 'hi' ? 'EN' : 'हिंदी'}
      </button>
    ),
  };
}

function useNarration(text: string, lang: Language) {
  const [enabled, setEnabled] = useState(false);
  const [issue, setIssue] = useState(false);
  const [repeat, replay] = useState(0);
  useEffect(() => {
    if (!text || !enabled) return;
    let live = true;
    const fail = () => {
      if (live) {
        setIssue(true);
        setEnabled(false);
      }
    };
    try {
      const synth = window.speechSynthesis;
      const voices = synth.getVoices();
      const voice =
        voices.find((v) => v.lang.toLowerCase().startsWith(lang) && v.localService) ||
        voices.find((v) => v.lang.toLowerCase().startsWith(lang));
      if (voices.length && !voice) return fail();
      const message = new SpeechSynthesisUtterance(text);
      message.lang = voice?.lang || (lang === 'hi' ? 'hi-IN' : 'en-US');
      if (voice) message.voice = voice;
      message.onerror = fail;
      setIssue(false);
      synth.speak(message);
      return () => {
        live = false;
        synth.cancel();
      };
    } catch {
      fail();
    }
  }, [enabled, text, lang, repeat]);
  const label = enabled
    ? lang === 'hi'
      ? 'आवाज़ बंद करो'
      : 'Mute coach'
    : lang === 'hi'
      ? 'सुनो'
      : 'Listen to coach';
  return {
    issue,
    controls: (
      <>
        {enabled && (
          <button className={chip} onClick={() => replay((i) => i + 1)} aria-label="Replay commentary">
            <RotateCcw size={14} />
          </button>
        )}
        <button
          className={chip}
          title={label}
          aria-label={label}
          aria-pressed={enabled}
          onClick={() => setEnabled(!enabled)}
        >
          {enabled ? <Volume2 size={15} /> : <VolumeX size={15} />}
        </button>
      </>
    ),
  };
}

export function CoachCard({
  result,
  ply,
  before,
}: {
  result: GameAnalysisResult;
  ply: number;
  before: boolean;
}) {
  const { lang, switcher } = useCoachLanguage();
  const hi = lang === 'hi';
  const idea = useMemo(() => coachMove(result, ply, lang), [result, ply, lang]);
  const { issue, controls } = useNarration(idea?.speech || '', lang);
  const dialog = useRef<HTMLDialogElement>(null);
  const [mode, setMode] = useState<'show' | 'try' | null>(null);
  useEffect(() => {
    if (!mode) return;
    const modal = dialog.current;
    modal?.showModal();
    return () => modal?.close();
  }, [mode]);
  useEffect(() => {
    setMode(null);
  }, [ply, result.gameId]);
  if (!idea) return null;
  const { m, heading, label, title, text, best, why, alternativeTitle, line, different, bad } = idea;
  return (
    <section
      className="border border-edge rounded-xl bg-surface-subtle p-3 text-sm text-ink space-y-2"
      data-testid="acharya-hari"
    >
      <header className="flex items-center flex-wrap justify-between gap-1">
        <Link to="/coach" className="flex items-center gap-2 font-bold hover:underline">
          <GraduationCap size={19} className="text-success" />
          Acharya Hari
        </Link>
        <div className="flex gap-1">
          {switcher}
          {controls}
        </div>
      </header>
      {issue && (
        <p role="status" className="text-xs text-ink-secondary">
          {hi ? 'इस डिवाइस पर हिंदी आवाज़ नहीं मिली।' : 'Voice unavailable on this device.'}
        </p>
      )}
      <div className="flex gap-2 items-baseline justify-between flex-wrap text-xs font-semibold">
        <span>
          {before ? (hi ? 'चाल से पहले · ' : 'Before · ') : ''}
          {heading}
        </span>
        <span className={bad ? 'text-danger' : 'text-success'}>{label}</span>
      </div>
      <div aria-live="polite" lang={lang} className="text-ink-secondary leading-relaxed">
        <strong className="text-ink">{title}. </strong>
        {text}
      </div>
      {different && (
        <div lang={lang} className="text-xs leading-relaxed border-l-2 border-emerald-600 pl-2">
          <b>
            {bad ? (hi ? 'बेहतर चाल' : 'Best move') : hi ? 'इंजन की पसंद' : 'Engine choice'} · {best}
          </b>
          {why && (
            <>
              {' '}
              · {alternativeTitle}
              <div className="text-ink-secondary">{why}</div>
            </>
          )}
        </div>
      )}
      {line.length > 0 && (
        <div className="flex flex-wrap gap-2">
          <button className={primary} onClick={() => setMode('show')}>
            <Play size={13} />
            {hi ? 'लाइन देखो' : 'Show me'}
          </button>
          <button className={chip} onClick={() => setMode('try')}>
            <RotateCcw size={13} />
            {hi ? 'खुद खेलो' : 'Try again'}
          </button>
        </div>
      )}
      {mode && (
        <dialog
          aria-label="Acharya Hari practice"
          ref={dialog}
          onKeyDown={(event) => event.stopPropagation()}
          onCancel={() => setMode(null)}
          className="m-auto w-[min(94vw,456px)] max-h-[92dvh] overflow-y-auto bg-surface text-ink border border-edge rounded-2xl p-4 backdrop:bg-black/75"
        >
          <div className="flex items-center justify-between font-bold mb-3">
            Acharya Hari
            <button className={chip} aria-label="Close practice" onClick={() => setMode(null)}>
              <X size={16} />
            </button>
          </div>
          <Practice move={m} mode={mode} lang={lang} id={'puz_' + result.gameId + '_' + m.ply} />
        </dialog>
      )}
    </section>
  );
}
