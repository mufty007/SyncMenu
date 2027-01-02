import { useState } from "react";
import { ImageIcon } from "lucide-react";

export default function ItemPhoto({ url, size = 44 }: { url: string | null; size?: number }) {
  const [broken, setBroken] = useState<string | null>(null);
  const box = "shrink-0 rounded-xl";
  if (url && broken !== url) {
    return <img src={url} alt="" loading="lazy" className={`${box} bg-cloud object-cover`} style={{ width: size, height: size }} onError={() => setBroken(url)} />;
  }
  return (
    <span aria-hidden className={`${box} flex items-center justify-center bg-cloud text-smoke/50`} style={{ width: size, height: size }}>
      <ImageIcon size={Math.round(size * 0.42)} strokeWidth={1.7} />
    </span>
  );
}
