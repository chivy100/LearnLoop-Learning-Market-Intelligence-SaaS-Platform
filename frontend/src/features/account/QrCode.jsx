import { useMemo } from 'react';
import qrcode from 'qrcode-generator';

/** Draws the address as a QR picture in the browser, so the secret never goes to another service. */
export default function QrCode({ text, label }) {
  const { size, path } = useMemo(() => {
    const code = qrcode(0, 'M');
    code.addData(text);
    code.make();
    const count = code.getModuleCount();
    let drawing = '';
    for (let row = 0; row < count; row += 1) {
      for (let column = 0; column < count; column += 1) if (code.isDark(row, column)) drawing += `M${column + 4} ${row + 4}h1v1h-1z`;
    }
    return { size: count + 8, path: drawing };
  }, [text]);
  return (
    <svg viewBox={`0 0 ${size} ${size}`} role="img" aria-label={label} className="h-48 w-48 rounded-xl border border-hairline" shapeRendering="crispEdges">
      <rect width={size} height={size} fill="#fff" />
      <path d={path} fill="#000" />
    </svg>
  );
}
