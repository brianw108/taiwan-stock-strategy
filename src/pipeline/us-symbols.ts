/**
 * 美股追蹤清單：只收在 Nasdaq 掛牌的股票與 ETF（2026-12 依 Yahoo 的掛牌交易所逐檔核對）。
 * 紐約證交所（NYSE、NYSE Arca）掛牌的不收，例如台積電 ADR、Arista、JPMorgan、SPY。要增減直接改這裡。
 */
export const US_SYMBOLS: [symbol: string, name: string][] = [
  ['AAPL', 'Apple'], ['MSFT', 'Microsoft'], ['NVDA', 'NVIDIA'], ['GOOGL', 'Alphabet'], ['AMZN', 'Amazon'],
  ['META', 'Meta'], ['TSLA', 'Tesla'], ['AVGO', 'Broadcom'], ['AMD', 'AMD'],
  ['NFLX', 'Netflix'], ['COST', 'Costco'], ['ADBE', 'Adobe'],
  ['INTC', 'Intel'], ['QCOM', 'Qualcomm'], ['MU', 'Micron'], ['AMAT', 'Applied Materials'], ['LRCX', 'Lam Research'],
  ['KLAC', 'KLA'], ['ASML', 'ASML'], ['TXN', 'Texas Instruments'], ['MRVL', 'Marvell'], ['ARM', 'Arm'],
  ['SMCI', 'Super Micro'], ['PLTR', 'Palantir'],
  ['PANW', 'Palo Alto'], ['CRWD', 'CrowdStrike'], ['SHOP', 'Shopify'], ['ABNB', 'Airbnb'],
  ['COIN', 'Coinbase'], ['PYPL', 'PayPal'], ['SBUX', 'Starbucks'],
  ['PEP', 'PepsiCo'], ['WMT', 'Walmart'],
 
 
  ['CSCO', 'Cisco'], ['CEG', 'Constellation Energy'],
  ['QQQ', 'Nasdaq 100 ETF'], ['SOXX', '半導體 ETF'],
  ['TLT', '美債 20 年 ETF'], ['SMH', 'VanEck 半導體 ETF'],
  ['SPCX', 'SpaceX'],
  ['ANT', 'Anthropic'],
  // Nasdaq 100 成分股（依 2025–2026 年成分整理，指數每年 12 月調整，需定期核對）
  ['GOOG', 'Alphabet C'], ['TMUS', 'T-Mobile'], ['LIN', 'Linde'], ['ISRG', 'Intuitive Surgical'],
  ['INTU', 'Intuit'], ['AMGN', 'Amgen'], ['BKNG', 'Booking'], ['HON', 'Honeywell'], ['CMCSA', 'Comcast'],
  ['VRTX', 'Vertex'], ['ADP', 'ADP'], ['GILD', 'Gilead'], ['MELI', 'MercadoLibre'],
  ['ADI', 'Analog Devices'], ['PDD', 'PDD'], ['APP', 'AppLovin'], ['MSTR', 'MicroStrategy'], ['CTAS', 'Cintas'],
  ['CDNS', 'Cadence'], ['SNPS', 'Synopsys'], ['MDLZ', 'Mondelez'], ['REGN', 'Regeneron'], ['FTNT', 'Fortinet'],
  ['ORLY', "O'Reilly"], ['MAR', 'Marriott'], ['CSX', 'CSX'], ['DASH', 'DoorDash'], ['ADSK', 'Autodesk'],
  ['PCAR', 'PACCAR'], ['ROP', 'Roper'], ['CPRT', 'Copart'], ['NXPI', 'NXP'], ['CHTR', 'Charter'],
  ['MNST', 'Monster'], ['PAYX', 'Paychex'], ['AEP', 'AEP'], ['ROST', 'Ross Stores'], ['WDAY', 'Workday'],
  ['FAST', 'Fastenal'], ['KDP', 'Keurig Dr Pepper'], ['ODFL', 'Old Dominion'], ['BKR', 'Baker Hughes'],
  ['EXC', 'Exelon'], ['VRSK', 'Verisk'], ['CTSH', 'Cognizant'], ['XEL', 'Xcel Energy'],
  ['TEAM', 'Atlassian'], ['DDOG', 'Datadog'], ['TTWO', 'Take-Two'], ['IDXX', 'IDEXX'], ['ZS', 'Zscaler'],
  ['CCEP', 'Coca-Cola Europacific'], ['AXON', 'Axon'], ['LULU', 'Lululemon'], ['GEHC', 'GE HealthCare'], ['CSGP', 'CoStar'],
  ['DXCM', 'DexCom'], ['TTD', 'Trade Desk'], ['FANG', 'Diamondback'], ['ON', 'ON Semi'],
  ['MCHP', 'Microchip'], ['CDW', 'CDW'], ['BIIB', 'Biogen'], ['GFS', 'GlobalFoundries'],
  ['MDB', 'MongoDB'],
  ['TRI', 'Thomson Reuters'],
  // 費城半導體（SOX）成分股
  ['TER', 'Teradyne'], ['ENTG', 'Entegris'], ['MPWR', 'Monolithic Power'], ['SWKS', 'Skyworks'],
  ['MKSI', 'MKS'], ['LSCC', 'Lattice'],
  ['ALAB', 'Astera Labs'], ['CRDO', 'Credo'], ['AMKR', 'Amkor'],
  ['RMBS', 'Rambus'], ['TSEM', 'Tower Semi'], ['NVMI', 'Nova'],
]

/** 大盤指數（走 Yahoo）。key 是前端用的代號。 */
export const INDEXES: [key: string, yahoo: string, name: string, market: 'tw' | 'us'][] = [
  ['TAIEX', '^TWII', '加權指數', 'tw'],
  ['SPX', '^GSPC', 'S&P 500', 'us'],
  ['NDX', '^IXIC', 'Nasdaq', 'us'],
  ['SOX', '^SOX', '費城半導體', 'us'],
]
