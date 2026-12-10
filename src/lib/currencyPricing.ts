import { parseServiceConfig } from '@/lib/storefrontConfig';
import type {Provider,Service} from '@/types/booking';
export function servicePriceLines(provider:Provider,service:Service): Array<{currency:'EGP'|'SDG';amount:number}>{const mode=service.currencyMode||provider.currencyMode||'SDG';const legacy=Number(service.fullPrice)||0;const egp=Number(service.priceEgp)||((mode==='EGP'||mode==='BOTH')?legacy:0);const sdg=Number(service.priceSdg)||((mode==='SDG'||mode==='BOTH')?legacy:0);if(mode==='BOTH')return [{currency:'EGP',amount:egp},{currency:'SDG',amount:sdg}];return [{currency:mode==='EGP'?'EGP':'SDG',amount:mode==='EGP'?egp:sdg}];}
export function formatCurrency(amount:number,currency:string){return `${new Intl.NumberFormat('en').format(amount)} ${currency}`}

export function formatConfiguredServicePrice(
  provider: Provider,
  service: Service,
  preferredCurrency?: string,
  startingFromWord = 'From',
): string {
  const lines = servicePriceLines(provider, service);
  const line = (preferredCurrency ? lines.find((l) => l.currency === preferredCurrency) : undefined) ?? lines[0];
  if (!line) return '';
  const cfg = parseServiceConfig(service.serviceConfig);
  const unitSuffix = cfg.unitLabel ? ` / ${cfg.unitLabel}` : '';
  if (cfg.pricingMode === 'range' && cfg.maxPrice > line.amount) {
    return `${new Intl.NumberFormat('en').format(line.amount)}–${formatCurrency(cfg.maxPrice, line.currency)}${unitSuffix}`;
  }
  if (cfg.pricingMode === 'starting_from') {
    return `${startingFromWord} ${formatCurrency(line.amount, line.currency)}${unitSuffix}`;
  }
  return `${formatCurrency(line.amount, line.currency)}${unitSuffix}`;
}
