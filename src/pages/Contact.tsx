import { useState, type FormEvent } from "react";
import { Clock, Mail, MessageCircleQuestion } from "lucide-react";
import Reveal from "../components/Reveal";
import { SiteFooter, SiteHeader } from "../components/SiteChrome";

const SUPPORT_EMAIL = "support@syncmenu.app";

export default function Contact() {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [message, setMessage] = useState("");

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    const subject = encodeURIComponent(`SyncMenu — message from ${name || "a visitor"}`);
    const body = encodeURIComponent(`${message}\n\n— ${name}${email ? ` (${email})` : ""}`);
    window.location.href = `mailto:${SUPPORT_EMAIL}?subject=${subject}&body=${body}`;
  }

  return (
    <div className="marketing-shell">
      <SiteHeader />

      <section className="sky -mt-[4.75rem] px-5 pb-44 pt-36 text-center">
        <h1 className="headline text-[2.75rem] sm:text-6xl">Talk to a person</h1>
        <p className="mx-auto mt-5 max-w-[44ch] text-pretty text-base leading-relaxed text-ink/80 sm:text-lg">
          Ask about the public page, ordering, loyalty, the till, kitchen, Clover, or pricing.
        </p>
      </section>
      <section className="relative z-10 mx-auto max-w-6xl px-5 pb-24 sm:px-8">
        <div className="-mt-28 grid items-start gap-6 lg:grid-cols-[320px_1fr]">
          <div className="space-y-4">
            {[
              {
                icon: Mail,
                title: "Email us",
                body: (
                  <a href={`mailto:${SUPPORT_EMAIL}`} className="font-medium text-rust">
                    {SUPPORT_EMAIL}
                  </a>
                ),
              },
              {
                icon: Clock,
                title: "Response time",
                body: "Usually within one business day.",
              },
              {
                icon: MessageCircleQuestion,
                title: "Before you write",
                body: "Till or kitchen not updating? Reload the POS app or kitchen screen. They reconnect by themselves.",
              },
            ].map(({ icon: Icon, title, body }, i) => (
              <Reveal key={title} delay={i * 80}>
                <div className="flex gap-4 rounded-3xl bg-cloud p-5">
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-white">
                    <Icon size={19} className="text-rust" strokeWidth={1.75} />
                  </div>
                  <div>
                    <p className="font-semibold">{title}</p>
                    <p className="mt-1 text-sm text-smoke">{body}</p>
                  </div>
                </div>
              </Reveal>
            ))}
          </div>

          <Reveal delay={120}>
            <form onSubmit={handleSubmit} className="rounded-[2rem] bg-white p-7 shadow-[0_30px_70px_-35px_rgba(120,45,10,0.45)] sm:p-9">
              <h2 className="text-2xl font-medium tracking-[-0.03em]">Send a message</h2>
              <p className="mt-1 text-xs text-smoke">
                This opens your email app with everything filled in.
              </p>
              <div className="mt-5 grid gap-4 sm:grid-cols-2">
                <div>
                  <label className="label" htmlFor="c-name">
                    Your name
                  </label>
                  <input
                    id="c-name"
                    className="input"
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                  />
                </div>
                <div>
                  <label className="label" htmlFor="c-email">
                    Email
                  </label>
                  <input
                    id="c-email"
                    type="email"
                    className="input"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                  />
                </div>
              </div>
              <div className="mt-4">
                <label className="label" htmlFor="c-message">
                  Message
                </label>
                <textarea
                  id="c-message"
                  rows={6}
                  className="input resize-y"
                  required
                  placeholder="Tell us about your shop and what you need…"
                  value={message}
                  onChange={(e) => setMessage(e.target.value)}
                />
              </div>
              <button type="submit" className="btn-primary mt-5">
                <Mail size={15} strokeWidth={1.75} /> Send message
              </button>
            </form>
          </Reveal>
        </div>
      </section>

      <SiteFooter />
    </div>
  );
}
