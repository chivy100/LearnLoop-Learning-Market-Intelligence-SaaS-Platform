import net from 'node:net';

/**
 * Asks a ClamAV daemon about a file (INSTREAM protocol). An answer that cannot be obtained is an error,
 * so the file stays "not scanned" instead of being treated as safe.
 */
export function createClamAvScanner({ host, port, timeoutMs = 20_000 }) {
  return Object.freeze({
    scan(bytes) {
      return new Promise((resolve, reject) => {
        const socket = net.connect({ host, port });
        let answer = '';
        socket.setTimeout(timeoutMs, () => socket.destroy(new Error('Virus scan timed out')));
        socket.on('error', reject);
        socket.on('data', (chunk) => { answer += chunk.toString('latin1'); });
        socket.on('end', () => {
          const text = answer.replaceAll('\0', '').trim();
          if (/\bOK$/u.test(text)) resolve('clean');
          else if (/\bFOUND$/u.test(text)) resolve('infected');
          else reject(new Error('Virus scan gave no result'));
        });
        socket.on('connect', () => {
          socket.write('zINSTREAM\0');
          for (let at = 0; at < bytes.length; at += 65_536) {
            const part = bytes.subarray(at, at + 65_536);
            const size = Buffer.alloc(4);
            size.writeUInt32BE(part.length);
            socket.write(size);
            socket.write(part);
          }
          socket.write(Buffer.alloc(4));
        });
      });
    },
  });
}
