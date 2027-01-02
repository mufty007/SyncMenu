import { useState } from "react";
import { Link } from "react-router-dom";
import { Check, Copy, Printer } from "lucide-react";
import { QRCodeSVG } from "qrcode.react";
import { toast } from "../../lib/feedback";
import { Section } from "../ui";

export function CopyButton({ text, label = "Copy link", className = "btn-secondary" }: { text: string; label?: string; className?: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      className={`${className} min-h-11`}
      onClick={() => {
        navigator.clipboard.writeText(text).then(
          () => {
            setCopied(true);
            setTimeout(() => setCopied(false), 2000);
          },
          () => toast("Your browser blocked copying. Select the link and copy it.", true)
        );
      }}
    >
      {copied ? <Check size={15} /> : <Copy size={15} />} {copied ? "Copied" : label}
    </button>
  );
}

const PRINTS = [["poster", "A4 poster"], ["tent", "Table tent card"], ["stickers", "Sticker sheet"], ["table-tents", "One code per table"]] as const;

export default function SharePanel({ hubUrl, nfcUrl }: { hubUrl: string; nfcUrl: string }) {
  return (
    <div className="space-y-6">
      <Section title="Your QR code" hint="One code for the window, the tables and the bags. It keeps working when you change your page or your address.">
        <div className="flex flex-wrap items-center gap-6">
          <div className="rounded-2xl bg-white p-3 ring-1 ring-mist">
            <QRCodeSVG value={hubUrl} size={148} />
          </div>
          <div className="grid flex-1 basis-60 gap-2 sm:grid-cols-2">
            {PRINTS.map(([format, label]) => (
              <Link key={format} to={`/app/print-qr/${format}`} className="btn-secondary min-h-11">
                <Printer size={15} /> {label}
              </Link>
            ))}
          </div>
        </div>
      </Section>
      <Section
        title="Loyalty tag"
        hint="Write this link to an NFC sticker. A tap opens the guest's loyalty card."
        actions={<Link to="/app/loyalty" className="btn-ghost min-h-11">Loyalty settings</Link>}
      >
        <div className="flex flex-wrap items-center gap-3">
          <p className="min-w-0 flex-1 basis-60 break-all font-mono text-xs">{nfcUrl}</p>
          <CopyButton text={nfcUrl} />
        </div>
      </Section>
    </div>
  );
}
