/** 美股追蹤清單（大型權值 + 半導體 + 熱門成長股）。要增減直接改這裡。 */
export const US_SYMBOLS: [symbol: string, name: string][] = [
  ['AAPL', 'Apple'], ['MSFT', 'Microsoft'], ['NVDA', 'NVIDIA'], ['GOOGL', 'Alphabet'], ['AMZN', 'Amazon'],
  ['META', 'Meta'], ['TSLA', 'Tesla'], ['AVGO', 'Broadcom'], ['TSM', '台積電 ADR'], ['AMD', 'AMD'],
  ['NFLX', 'Netflix'], ['COST', 'Costco'], ['ADBE', 'Adobe'], ['CRM', 'Salesforce'], ['ORCL', 'Oracle'],
  ['INTC', 'Intel'], ['QCOM', 'Qualcomm'], ['MU', 'Micron'], ['AMAT', 'Applied Materials'], ['LRCX', 'Lam Research'],
  ['KLAC', 'KLA'], ['ASML', 'ASML'], ['TXN', 'Texas Instruments'], ['MRVL', 'Marvell'], ['ARM', 'Arm'],
  ['SMCI', 'Super Micro'], ['DELL', 'Dell'], ['PLTR', 'Palantir'], ['SNOW', 'Snowflake'], ['NOW', 'ServiceNow'],
  ['PANW', 'Palo Alto'], ['CRWD', 'CrowdStrike'], ['SHOP', 'Shopify'], ['UBER', 'Uber'], ['ABNB', 'Airbnb'],
  ['COIN', 'Coinbase'], ['PYPL', 'PayPal'], ['DIS', 'Disney'], ['NKE', 'Nike'], ['SBUX', 'Starbucks'],
  ['MCD', "McDonald's"], ['KO', 'Coca-Cola'], ['PEP', 'PepsiCo'], ['WMT', 'Walmart'], ['HD', 'Home Depot'],
  ['JPM', 'JPMorgan'], ['BAC', 'Bank of America'], ['GS', 'Goldman Sachs'], ['MS', 'Morgan Stanley'], ['V', 'Visa'],
  ['MA', 'Mastercard'], ['BRK-B', 'Berkshire B'], ['UNH', 'UnitedHealth'], ['LLY', 'Eli Lilly'], ['JNJ', 'Johnson & Johnson'],
  ['PFE', 'Pfizer'], ['MRK', 'Merck'], ['ABBV', 'AbbVie'], ['XOM', 'ExxonMobil'], ['CVX', 'Chevron'],
  ['BA', 'Boeing'], ['CAT', 'Caterpillar'], ['GE', 'GE Aerospace'], ['LMT', 'Lockheed Martin'], ['IBM', 'IBM'],
  ['CSCO', 'Cisco'], ['ANET', 'Arista'], ['VRT', 'Vertiv'], ['CEG', 'Constellation Energy'], ['T', 'AT&T'],
  ['SPY', 'S&P 500 ETF'], ['QQQ', 'Nasdaq 100 ETF'], ['SOXX', '半導體 ETF'], ['IWM', 'Russell 2000 ETF'], ['DIA', '道瓊 ETF'],
  ['TLT', '美債 20 年 ETF'], ['GLD', '黃金 ETF'], ['SMH', 'VanEck 半導體 ETF'],
  ['SPCX', 'SpaceX'],
]

/** 大盤指數（走 Yahoo）。key 是前端用的代號。 */
export const INDEXES: [key: string, yahoo: string, name: string, market: 'tw' | 'us'][] = [
  ['TAIEX', '^TWII', '加權指數', 'tw'],
  ['SPX', '^GSPC', 'S&P 500', 'us'],
  ['NDX', '^IXIC', 'Nasdaq', 'us'],
  ['SOX', '^SOX', '費城半導體', 'us'],
]
