/** Operator secrets only. No provider URL or key is accepted in a public request. */
export function multichainConfig() {
  const environment: Record<string, string | undefined> = typeof process !== 'undefined' ? process.env : {};
  let solanaRpcUrl: string | null = null;
  if (environment.SOLANA_RPC_URL) {
    try {
      const value = new URL(environment.SOLANA_RPC_URL);
      if (value.protocol === 'https:' && !value.username && !value.password && !value.hash) solanaRpcUrl = value.href;
    } catch { /* Invalid operator configuration falls back to the documented public pool. */ }
  }
  const tronGridApiKey = environment.TRONGRID_API_KEY?.trim();
  return { solanaRpcUrl, tronGridApiKey: tronGridApiKey && !/[\r\n]/.test(tronGridApiKey) ? tronGridApiKey : null,
    invalidSolanaRpcUrl: !!environment.SOLANA_RPC_URL && !solanaRpcUrl };
}
