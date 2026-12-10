import { parseServiceConfig } from './storefrontConfig';
import type { Provider, Service } from '../types/booking';

export function servicePriceLines(provider: Provider, service: Service): Array<{ currency: 'EGP' | 'SDG'; amount: number }> {
  const mode = service.currencyMode || provider.currencyMode || 'SDG';
  const legacy = Number(service.fullPrice) || 0;
  const egp = Number(service.priceEgp) || (mode === 'EGP' || mode === 'BOTH' ? legacy : 0);
  const sdg = Number(service.priceSdg) || (mode === 'SDG' || mode === 'BOTH' ? legacy : 0);
  if (mode === 'BOTH') return [{ currency: 'EGP', amount: egp }, { currency: 'SDG', amount: sdg }];
  return [{ currency: mode === 'EGP' ? 'EGP' : 'SDG', amount: mode === 'EGP' ? egp : sdg }];
}

export function formatCurrency(amount: number, currency: string) {
  return `${new Intl.NumberFormat('en').format(amount)} ${currency}`;
}

function roundMoney(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

export function serviceDepositLines(
  provider: Pick<Provider, 'currencyMode' | 'depositPercent'>,
  service: Pick<Service, 'currencyMode' | 'fullPrice' | 'priceEgp' | 'priceSdg' | 'depositAmount'>,
): Array<{ currency: 'EGP' | 'SDG'; amount: number }> {
  const lines = servicePriceLines(provider as Provider, service as Service);
  const legacyBase = Math.max(0, Number(service.fullPrice) || 0);
  const fixedDeposit = Math.max(0, Number(service.depositAmount) || 0);
  const pct = Math.min(100, Math.max(0, Number(provider.depositPercent) || 0));

  return lines.map(({ currency, amount }) => {
    const cleanPrice = Math.max(0, amount);
    const deposit =
      fixedDeposit > 0
        ? legacyBase > 0
          ? roundMoney(Math.min(cleanPrice, (fixedDeposit / legacyBase) * cleanPrice))
          : roundMoney(Math.min(cleanPrice, fixedDeposit))
        : roundMoney((cleanPrice * pct) / 100);
    return { currency, amount: deposit };
  });
}

export function formatConfiguredDepositPrice(
  provider: Pick<Provider, 'currencyMode' | 'depositPercent'>,
  service: Pick<Service, 'currencyMode' | 'fullPrice' | 'priceEgp' | 'priceSdg' | 'depositAmount'>,
  preferredCurrency?: string,
): string {
  const lines = serviceDepositLines(provider, service);
  if (preferredCurrency) {
    const matched = lines.find((line) => line.currency === preferredCurrency) ?? lines[0];
    return matched ? formatCurrency(matched.amount, matched.currency) : '';
  }
  return lines.map((line) => formatCurrency(line.amount, line.currency)).join(' / ');
}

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

export function formatConfiguredServiceAllPrices(
  provider: Provider,
  service: Service,
  startingFromWord = 'From',
): string {
  const lines = servicePriceLines(provider, service);
  if (lines.length <= 1) {
    return formatConfiguredServicePrice(provider, service, lines[0]?.currency, startingFromWord);
  }
  return lines.map((line) => formatCurrency(line.amount, line.currency)).join(' / ');
}
