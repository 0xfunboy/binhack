import type { Lang } from "./i18n";

export interface ResearchCopy {
  summary: string;
  methodology: string[];
  limits: string[];
  timeline: { title: string; detail: string }[];
  sources: Record<string, { title: string; summary: string }>;
}

/** Timeline order and source identifiers match lib/data/evidence.json. */
export const researchCopy: Record<Lang, ResearchCopy> = {
  en: {
    summary: "Follow the evidence behind the Binance incident. Two verified transactions borrowed 19,762.412971 ETH against 60 million USDT on Aave. The later transfer path contains mixed funds, so the value moving through each wallet must be distinguished from the amount originally borrowed.",
    methodology: [
      "Separate observed transactions, official estimates, risk-provider assessments and attribution hypotheses.",
      "Preserve UTC timestamps, block numbers, transaction hashes, asset identifiers and exact integer amounts.",
      "Match WETH debt to native ETH delivered by the gateway using the same transaction hash.",
      "Show mixed transfer values separately from borrowed-origin value. Count the originating funds once, regardless of the number of hops.",
      "A transfer establishes a movement between addresses. It does not establish common ownership.",
      "Keep current holdings and prices separate from valuations at the time of the incident.",
      "Distinguish a token issuer blacklist, an Aave reserve freeze and a full market pause.",
      "Treat the reference tracker's partial response as incomplete coverage. An absent entry does not establish a zero balance.",
      "Label data live only after a successful fresh request. Disclose missing pages, indexing delays and reorganization risk.",
      "An exchange or bridge deposit alone does not prove a sale or identify the destination on another chain.",
      "Read-only investigation requires no wallet connection, token approval, signature or transfer."
    ],
    limits: [
      "The verified onward route covers Ethereum mainnet only.",
      "No independently established final loss figure across all chains is available in this evidence set.",
      "Actor identity remains a sourced attribution, not a conclusion established by transfers alone.",
      "The final wallet's entire ETH balance cannot be attributed to Aave borrowing.",
      "Current custody blacklist status and health factor require successful live contract reads.",
      "Historical activity cannot establish whether repayment or liquidation will happen in the future."
    ],
    timeline: [
      { title: "Ethereum main sweep", detail: "Initial large transfer from Binance 14, linked in the primary incident response." },
      { title: "10 million USDT supplied", detail: "First collateral supply to Aave V3 Ethereum Core." },
      { title: "3,271.426166 WETH borrowed", detail: "A Borrow event records WETH debt; the gateway delivers the matching amount as native ETH." },
      { title: "50 million USDT supplied", detail: "Second collateral supply brings the deposited principal to 60 million USDT." },
      { title: "16,490.986806 WETH borrowed", detail: "The second Borrow event brings total original borrowing to 19,762.412971 WETH." },
      { title: "Mixed ETH forwarded", detail: "23,314.5 ETH leaves the borrower, combining borrowed funds with previously received ETH." },
      { title: "Aave reserve freezes begin", detail: "Approximate minute reported by the risk provider; separate from an issuer blacklist." },
      { title: "Risk-provider checkpoint", detail: "The update reports an overcollateralized position and normal liquidation eligibility." }
    ],
    sources: {
      "binance-update": { title: "Binance security incident update", summary: "Official impact estimate, containment actions and preliminary investigation status." },
      "binance-initial-freezes": { title: "Binance initial freeze figures", summary: "Early official snapshot: 1.567 billion USDT and 823 million USDC frozen." },
      "aave-response": { title: "Aave incident response", summary: "Risk-provider assessment and reserve-freeze scope." },
      "trm-analysis": { title: "TRM Labs incident analysis", summary: "Independent valuation and attributed actor assessment across ten chains." },
      "etherscan-borrower": { title: "Borrower address on Etherscan", summary: "Public explorer label and transaction evidence; labels remain sourced attribution." },
      "blockscout-borrower": { title: "Borrower transaction records", summary: "Indexed hashes, values, blocks and UTC timestamps for independent verification." },
      "aave-tokenization": { title: "Aave V3 tokenization", summary: "Official documentation for aTokens and underlying-asset custody." },
      "aave-liquidations": { title: "Health factor and liquidations", summary: "Official formula and conditions for collateral-backed debt liquidation." },
      "reference-tracker": { title: "Reference incident tracker", summary: "Secondary discovery feed with partial coverage, distinct from independently verified evidence." }
    }
  },
  es: {
    summary: "Sigue las pruebas del incidente de Binance. Dos transacciones verificadas obtuvieron 19.762,412971 ETH en préstamo contra 60 millones de USDT en Aave. La ruta posterior mezcla fondos de distintos orígenes: el valor transferido por cada dirección debe distinguirse del importe prestado inicialmente.",
    methodology: [
      "Distinguir transacciones observadas, estimaciones oficiales, evaluaciones de riesgo e hipótesis de atribución.",
      "Conservar las fechas UTC, los bloques, los hashes, los identificadores de activos y los importes enteros exactos.",
      "Relacionar la deuda en WETH con el ETH nativo entregado por la pasarela mediante el mismo hash de transacción.",
      "Mostrar por separado el total transferido y el importe procedente del préstamo. Contabilizar el origen una sola vez, independientemente de los saltos.",
      "Una transferencia demuestra un movimiento entre direcciones. No demuestra que pertenezcan al mismo titular.",
      "Separar los saldos y precios actuales de las valoraciones en el momento del incidente.",
      "Distinguir la lista de bloqueo del emisor, la congelación de una reserva de Aave y la pausa completa del mercado.",
      "Considerar incompleta la respuesta parcial del rastreador de referencia. La ausencia de un registro no demuestra un saldo cero.",
      "Marcar los datos como actualizados en directo solo tras una consulta reciente exitosa. Indicar páginas faltantes, retrasos del indexador y riesgo de reorganización.",
      "Un depósito en un exchange o puente no demuestra por sí solo una venta ni identifica el destino en otra cadena.",
      "La investigación de solo lectura no requiere conectar una cartera, aprobar tokens, firmar ni transferir fondos."
    ],
    limits: [
      "La ruta posterior verificada cubre únicamente la red principal de Ethereum.",
      "Estas pruebas no establecen de forma independiente una pérdida total definitiva en todas las cadenas.",
      "La identidad del responsable sigue siendo una atribución de las fuentes, no una conclusión demostrada solo por las transferencias.",
      "No puede atribuirse todo el saldo de ETH de la dirección final a los préstamos de Aave.",
      "El estado actual de bloqueo de la custodia y el factor de salud requieren consultas recientes exitosas a los contratos.",
      "La actividad histórica no permite determinar si habrá devolución o liquidación en el futuro."
    ],
    timeline: [
      { title: "Transferencia masiva en Ethereum", detail: "Transferencia inicial desde Binance 14, enlazada en la respuesta primaria al incidente." },
      { title: "Depósito de 10 millones de USDT", detail: "Primer aporte de garantía a Aave V3 Ethereum Core." },
      { title: "Préstamo de 3.271,426166 WETH", detail: "El evento Borrow registra deuda en WETH; la pasarela entrega el mismo importe en ETH nativo." },
      { title: "Depósito de 50 millones de USDT", detail: "El segundo aporte eleva el principal depositado a 60 millones de USDT." },
      { title: "Préstamo de 16.490,986806 WETH", detail: "El segundo evento Borrow eleva el préstamo original total a 19.762,412971 WETH." },
      { title: "Transferencia de ETH mezclado", detail: "Salen 23.314,5 ETH de la dirección prestataria, combinando el préstamo con ETH recibido antes." },
      { title: "Comienzan las congelaciones de reservas", detail: "Minuto aproximado comunicado por el proveedor de riesgo; distinto del bloqueo de un emisor." },
      { title: "Evaluación del proveedor de riesgo", detail: "La actualización informa de garantías superiores a la deuda y de liquidación normal disponible." }
    ],
    sources: {
      "binance-update": { title: "Actualización de seguridad de Binance", summary: "Estimación oficial del impacto, medidas de contención y estado preliminar de la investigación." },
      "binance-initial-freezes": { title: "Primeras cifras de congelación de Binance", summary: "Primer dato oficial: 1.567 millones de USDT y 823 millones de USDC congelados." },
      "aave-response": { title: "Respuesta de Aave al incidente", summary: "Evaluación de riesgo y alcance de la congelación de reservas." },
      "trm-analysis": { title: "Análisis del incidente de TRM Labs", summary: "Valoración independiente y atribución del responsable en diez cadenas." },
      "etherscan-borrower": { title: "Dirección prestataria en Etherscan", summary: "Etiqueta pública y pruebas de transacciones; las etiquetas son atribuciones del explorador." },
      "blockscout-borrower": { title: "Registros de la dirección prestataria", summary: "Hashes, importes, bloques y fechas UTC indexados para verificación independiente." },
      "aave-tokenization": { title: "Tokenización en Aave V3", summary: "Documentación oficial de aTokens y custodia de los activos subyacentes." },
      "aave-liquidations": { title: "Factor de salud y liquidaciones", summary: "Fórmula oficial y condiciones para liquidar deuda respaldada por garantías." },
      "reference-tracker": { title: "Rastreador de referencia del incidente", summary: "Fuente secundaria de descubrimiento con cobertura parcial, separada de las pruebas verificadas." }
    }
  },
  it: {
    summary: "Segui le prove dell'incidente Binance. Due transazioni verificate hanno ottenuto 19.762,412971 ETH in prestito contro 60 milioni di USDT su Aave. Il percorso successivo mescola fondi di diversa provenienza: il valore trasferito da ciascun indirizzo va distinto dall'importo inizialmente preso in prestito.",
    methodology: [
      "Distinguere transazioni osservate, stime ufficiali, valutazioni dei fornitori di rischio e ipotesi di attribuzione.",
      "Conservare orari UTC, numeri dei blocchi, hash, identificativi degli asset e importi interi esatti.",
      "Collegare il debito in WETH all'ETH nativo erogato dal gateway attraverso lo stesso hash di transazione.",
      "Mostrare separatamente il totale trasferito e la quota proveniente dal prestito. Contare i fondi originari una sola volta, indipendentemente dai passaggi.",
      "Un trasferimento dimostra un movimento tra indirizzi. Non dimostra che appartengano allo stesso soggetto.",
      "Separare saldi e prezzi attuali dalle valutazioni al momento dell'incidente.",
      "Distinguere la blacklist dell'emittente, il congelamento di una riserva Aave e la sospensione completa del mercato.",
      "Considerare incompleta la risposta parziale del tracker di riferimento. Un dato assente non dimostra un saldo nullo.",
      "Indicare i dati come aggiornati in tempo reale solo dopo una richiesta recente riuscita. Esplicitare pagine mancanti, ritardi di indicizzazione e rischio di riorganizzazione.",
      "Un deposito su exchange o bridge non dimostra da solo una vendita né identifica la destinazione su un'altra chain.",
      "L'indagine in sola lettura non richiede collegamento del wallet, approvazioni dei token, firme o trasferimenti."
    ],
    limits: [
      "Il percorso successivo verificato copre soltanto Ethereum mainnet.",
      "Queste prove non stabiliscono in modo indipendente una perdita finale complessiva su tutte le chain.",
      "L'identità dell'autore resta un'attribuzione delle fonti, non una conclusione dimostrata dai soli trasferimenti.",
      "L'intero saldo ETH dell'indirizzo finale non può essere attribuito ai prestiti Aave.",
      "Blacklist della custodia e health factor attuali richiedono letture dei contratti recenti e riuscite.",
      "L'attività storica non permette di stabilire se in futuro avverranno rimborsi o liquidazioni."
    ],
    timeline: [
      { title: "Trasferimento principale su Ethereum", detail: "Trasferimento iniziale da Binance 14, collegato nella risposta primaria all'incidente." },
      { title: "Depositati 10 milioni di USDT", detail: "Primo versamento di collaterale su Aave V3 Ethereum Core." },
      { title: "Presi in prestito 3.271,426166 WETH", detail: "L'evento Borrow registra debito in WETH; il gateway eroga lo stesso importo in ETH nativo." },
      { title: "Depositati 50 milioni di USDT", detail: "Il secondo versamento porta il capitale depositato a 60 milioni di USDT." },
      { title: "Presi in prestito 16.490,986806 WETH", detail: "Il secondo evento Borrow porta il prestito originario totale a 19.762,412971 WETH." },
      { title: "Trasferiti ETH di diversa provenienza", detail: "Dal debitore escono 23.314,5 ETH, che comprendono il prestito ed ETH già ricevuti." },
      { title: "Inizia il congelamento delle riserve Aave", detail: "Minuto approssimativo indicato dal fornitore di rischio; distinto dalla blacklist di un emittente." },
      { title: "Aggiornamento del fornitore di rischio", detail: "L'aggiornamento riporta collaterale superiore al debito e normale possibilità di liquidazione." }
    ],
    sources: {
      "binance-update": { title: "Aggiornamento di sicurezza Binance", summary: "Stima ufficiale dell'impatto, contenimento e stato preliminare dell'indagine." },
      "binance-initial-freezes": { title: "Prime cifre dei congelamenti Binance", summary: "Prima rilevazione ufficiale: congelati 1,567 miliardi di USDT e 823 milioni di USDC." },
      "aave-response": { title: "Risposta Aave all'incidente", summary: "Valutazione del rischio e perimetro del congelamento delle riserve." },
      "trm-analysis": { title: "Analisi dell'incidente di TRM Labs", summary: "Valutazione indipendente e attribuzione dell'autore su dieci chain." },
      "etherscan-borrower": { title: "Indirizzo del debitore su Etherscan", summary: "Etichetta pubblica e transazioni; le etichette restano attribuzioni dell'explorer." },
      "blockscout-borrower": { title: "Transazioni dell'indirizzo debitore", summary: "Hash, importi, blocchi e orari UTC indicizzati per la verifica indipendente." },
      "aave-tokenization": { title: "Tokenizzazione Aave V3", summary: "Documentazione ufficiale di aToken e custodia degli asset sottostanti." },
      "aave-liquidations": { title: "Health factor e liquidazioni", summary: "Formula ufficiale e condizioni per liquidare debito garantito da collaterale." },
      "reference-tracker": { title: "Tracker di riferimento dell'incidente", summary: "Fonte secondaria con copertura parziale, distinta dalle prove verificate autonomamente." }
    }
  },
  zh: {
    summary: "以证据追踪币安安全事件。两笔已核实交易在 Aave 存入 6,000 万 USDT 作为抵押，借出 19,762.412971 ETH。后续路径混合了不同来源的资金，因此每个地址的转账总额必须与最初借出的金额分开显示。",
    methodology: [
      "区分链上观察到的交易、官方估算、风险服务商评估与归因假设。",
      "保留 UTC 时间、区块高度、交易哈希、资产标识和精确的整数金额。",
      "通过同一交易哈希，将 WETH 债务与网关实际交付的原生 ETH 对应起来。",
      "将混合资金的转账总额与借款来源金额分别展示。无论经过多少跳，原始资金只计算一次。",
      "转账证明地址之间发生了资金移动，不证明两个地址由同一主体控制。",
      "将当前余额和价格与事件发生时的估值分开。",
      "区分代币发行方黑名单、Aave 储备冻结和整个市场暂停。",
      "参考追踪器的部分响应代表覆盖不完整。缺少记录不能证明余额为零。",
      "只有近期请求成功后才标记为实时数据，并披露缺失分页、索引延迟和链重组风险。",
      "向交易所或跨链桥转账本身不能证明已经卖出，也不能确定另一条链上的接收地址。",
      "只读调查无需连接钱包、授权代币、签名或转账。"
    ],
    limits: [
      "已核实的后续路径仅覆盖以太坊主网。",
      "本证据集尚未独立确定所有链上的最终损失总额。",
      "攻击者身份仍属于来源方的归因判断，不能仅凭转账关系确定。",
      "不能把最终地址的全部 ETH 余额归因于 Aave 借款。",
      "当前托管地址黑名单状态和健康因子需要成功读取实时合约数据。",
      "历史活动不能确定未来是否会还款或发生清算。"
    ],
    timeline: [
      { title: "以太坊主要资产转出", detail: "事件一手响应所链接的 Binance 14 初始大额转账。" },
      { title: "存入 1,000 万 USDT", detail: "首次向 Aave V3 Ethereum Core 提供抵押。" },
      { title: "借出 3,271.426166 WETH", detail: "Borrow 事件记录 WETH 债务，网关交付等额原生 ETH。" },
      { title: "存入 5,000 万 USDT", detail: "第二次抵押存款使存入本金达到 6,000 万 USDT。" },
      { title: "借出 16,490.986806 WETH", detail: "第二个 Borrow 事件使原始借款合计达到 19,762.412971 WETH。" },
      { title: "混合 ETH 转往下一地址", detail: "借款地址转出 23,314.5 ETH，其中包括借款与此前收到的 ETH。" },
      { title: "Aave 开始冻结储备", detail: "风险服务商报告的约略分钟时间，与发行方黑名单不同。" },
      { title: "风险服务商状态更新", detail: "更新指出抵押价值仍高于债务，正常清算机制可用。" }
    ],
    sources: {
      "binance-update": { title: "币安安全事件更新", summary: "官方影响估算、遏制措施和初步调查状态。" },
      "binance-initial-freezes": { title: "币安初期冻结数据", summary: "早期官方快照：冻结 15.67 亿 USDT 和 8.23 亿 USDC。" },
      "aave-response": { title: "Aave 事件响应", summary: "风险服务商评估及储备冻结范围。" },
      "trm-analysis": { title: "TRM Labs 事件分析", summary: "覆盖十条链的独立估值及攻击者归因判断。" },
      "etherscan-borrower": { title: "Etherscan 借款地址", summary: "公开浏览器标签和交易证据；标签属于来源方的归因。" },
      "blockscout-borrower": { title: "借款地址交易记录", summary: "索引中的哈希、金额、区块和 UTC 时间，可供独立核验。" },
      "aave-tokenization": { title: "Aave V3 代币化机制", summary: "aToken 与底层资产托管的官方文档。" },
      "aave-liquidations": { title: "健康因子与清算", summary: "抵押债务清算的官方计算公式和适用条件。" },
      "reference-tracker": { title: "事件参考追踪器", summary: "提供部分覆盖的二手发现数据，与独立核验的证据分开展示。" }
    }
  }
};
