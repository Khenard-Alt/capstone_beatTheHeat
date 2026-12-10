import React, { useEffect, useMemo, useRef, useState } from 'react';
import { MdOutlineChat, MdSend, MdSmartToy, MdKeyboardArrowDown } from 'react-icons/md';
import { Card } from '../../components/Card';
import { TeacherHeatReminder } from '../../components/TeacherHeatReminder';
import { generateScopedAdvisory } from '../../services/healthAdvisory.service';
import { buildHumanizedFallback } from '../../services/chatbotFallback';
import { renderMessageText } from '../../utils/chatText';
import '../../styles/TeacherPanel.css';

type ChatRole = 'teacher' | 'assistant';

interface ChatMessage {
  id: number;
  role: ChatRole;
  text: string;
  meta?: string;
}

const starterPrompts = [
  'Pwede pa ba ang PE ngayong danger level heat?',
  'Gumawa ka ng short advisory para sa klase ko.',
  'Ano ang dapat i-report kapag may nahihilo na estudyante?',
  'Paano ko sasabihin sa parents ang heat safety reminder?',
];

const inferLanguageFromQuery = (text: string): 'english' | 'tagalog' | 'taglish' => {
  const normalized = text.toLowerCase();
  const tagalogHints = ['ano', 'paano', 'bakit', 'kasi', 'dapat', 'pwede', 'ba', 'po', 'opo', 'yung', 'naman', 'huwag', 'delikado', 'init', 'tubig', 'klase'];
  if (tagalogHints.some((token) => normalized.includes(token))) return 'tagalog';
  const englishHints = ['what', 'why', 'how', 'should', 'can', 'please', 'safe', 'heat', 'school', 'advisory', 'recess'];
  if (englishHints.some((token) => normalized.includes(token))) return 'english';
  return 'taglish';
};

const Chatbot: React.FC = () => {
  const [messages, setMessages] = useState<ChatMessage[]>([
    {
      id: 1,
      role: 'assistant',
      text: 'Ako ang teacher heat advisor. Tanungin mo ako tungkol sa class safety, incident reporting, at school heat guidance.',
      meta: 'System scoped to teacher heat safety',
    },
  ]);
  const [input, setInput] = useState('');
  const [isThinking, setIsThinking] = useState(false);
  const messagesContainerRef = useRef<HTMLDivElement | null>(null);
  const [showScrollToBottom, setShowScrollToBottom] = useState(false);

  const scrollToBottom = (behavior: ScrollBehavior = 'smooth') => {
    const el = messagesContainerRef.current;
    if (el) {
      el.scrollTo({ top: el.scrollHeight, behavior });
    }
  };

  useEffect(() => {
    let secondFrame = 0;
    const firstFrame = window.requestAnimationFrame(() => {
      scrollToBottom('auto');
      secondFrame = window.requestAnimationFrame(() => scrollToBottom('smooth'));
    });

    return () => {
      window.cancelAnimationFrame(firstFrame);
      if (secondFrame) window.cancelAnimationFrame(secondFrame);
    };
  }, [messages, isThinking]);

  const handleMessagesScroll = (e: React.UIEvent<HTMLDivElement>) => {
    const el = e.currentTarget;
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    setShowScrollToBottom(distanceFromBottom > 120);
  };

  const scopePills = useMemo(() => ([
    'Class safety',
    'Conduct forms',
    'Incident reports',
    'Parent reminders',
  ]), []);

  const askAssistant = async (question: string) => {
    const trimmed = question.trim();
    if (!trimmed || isThinking) return;

    setMessages((prev) => [...prev, { id: Date.now(), role: 'teacher', text: trimmed }]);
    setInput('');
    setIsThinking(true);

    try {
      const scoped = await generateScopedAdvisory(trimmed, { single: true, lang: inferLanguageFromQuery(trimmed), audienceRole: 'teacher' });
      const reply = [
        scoped.singleResponse ?? scoped.summary,
        '',
        `Risk level: ${scoped.riskLevel}`,
        ...scoped.actions.slice(0, 3).map((item) => `• ${item}`),
        '',
        ...scoped.safetyTips.slice(0, 3).map((item) => `• ${item}`),
        '',
        scoped.scopeNote,
      ].join('\n');

      setMessages((prev) => [...prev, { id: Date.now() + 1, role: 'assistant', text: reply, meta: 'Generated from current heat context' }]);
    } catch (error) {
      console.error('Teacher chatbot request failed:', error);
      const fallback = await buildHumanizedFallback('teacher');
      setMessages((prev) => [...prev, { id: Date.now() + 1, role: 'assistant', text: fallback.text, meta: fallback.meta }]);
    } finally {
      setIsThinking(false);
    }
  };

  return (
    <div className="teacher-page-shell">
      <div className="teacher-hero">
        <div>
          <p className="teacher-eyebrow">Teacher panel</p>
          <h1>Chatbot</h1>
          <p>Ask short questions about heat-related class decisions and get a scoped advisory.</p>
        </div>
        <div className="teacher-hero-card">
          <MdSmartToy className="teacher-hero-icon" />
          <div>
            <strong>Teacher assistant</strong>
          </div>
        </div>
      </div>

      <div className="teacher-chatbot-shell">
        <Card className="teacher-chatboard teacher-panel-card" noPadding>
          <div className="teacher-chat-header">
            <div>
              <h2>Usapan</h2>
              <p>Tagalog, English, o Taglish — suportado.</p>
            </div>
          </div>

          <div className="teacher-chat-messages-wrap">
            <div className="teacher-chat-messages" ref={messagesContainerRef} onScroll={handleMessagesScroll}>
              {messages.map((message) => (
                <div key={message.id} className={`teacher-chat-message ${message.role}`}>
                  <div className="teacher-chat-avatar">
                    {message.role === 'assistant' ? <MdSmartToy /> : <MdOutlineChat />}
                  </div>
                  <div className="teacher-chat-bubble">
                    {message.meta && <span className="teacher-chat-meta">{message.meta}</span>}
                    <p style={{ margin: 0, whiteSpace: 'pre-wrap' }}>{renderMessageText(message.text)}</p>
                  </div>
                </div>
              ))}

              {isThinking && (
                <div className="teacher-chat-message assistant">
                  <div className="teacher-chat-avatar"><MdSmartToy /></div>
                  <div className="teacher-chat-bubble">
                    <span className="teacher-chat-meta">Thinking</span>
                    <p style={{ margin: 0 }}>Iniisip ang current heat context...</p>
                  </div>
                </div>
              )}
            </div>

            {showScrollToBottom && (
              <button
                type="button"
                className="teacher-chat-scroll-to-bottom"
                onClick={() => scrollToBottom()}
                aria-label="Scroll to newest message"
              >
                <MdKeyboardArrowDown />
              </button>
            )}
          </div>

          <div className="teacher-chat-prompts">
            {starterPrompts.map((prompt) => (
              <button key={prompt} type="button" onClick={() => void askAssistant(prompt)}>
                {prompt}
              </button>
            ))}
          </div>

          <div className="teacher-chat-input-row">
            <input
              type="text"
              value={input}
              onChange={(event) => setInput(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter') {
                  void askAssistant(input);
                }
              }}
              placeholder="Magtanong tungkol sa class safety..."
            />
            <button type="button" className="btn btn-primary chat-send-button" aria-label="Send message" title="Send message" onClick={() => void askAssistant(input)} disabled={!input.trim() || isThinking}>
              <MdSend /> Tanungin ang AI
            </button>
          </div>
        </Card>

        <div className="teacher-side-stack">
          <Card title="Scope" className="teacher-panel-card">
            <div className="teacher-pill-list">
              {scopePills.map((pill) => (
                <span key={pill} className="teacher-pill accent">{pill}</span>
              ))}
            </div>
          </Card>

          <Card title="Best prompts" className="teacher-panel-card">
            <ul className="teacher-list">
              <li>Ask for a one-line advisory for today’s class.</li>
              <li>Ask how to word a parent reminder.</li>
              <li>Ask what to do for symptoms like dizziness or nausea.</li>
            </ul>
          </Card>

          <TeacherHeatReminder title="Quick hint" />
        </div>
      </div>
    </div>
  );
};

export default Chatbot;