// Lets Node run lib/*.ts directly (imports without an extension) and gives the stores a socket that the test controls.
import { registerHooks } from 'node:module';

registerHooks({
  resolve(specifier, context, next) {
    if (specifier === 'socket.io-client') {
      return { url: 'data:text/javascript,export const io=()=>globalThis.fakeSocket;', shortCircuit: true };
    }
    if (/^\.\.?\//.test(specifier) && !/\.(ts|mjs|js)$/.test(specifier) && !context.parentURL?.includes('node_modules')) {
      return next(`${specifier}.ts`, context);
    }
    return next(specifier, context);
  },
});
