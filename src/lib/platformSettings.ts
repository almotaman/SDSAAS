import 'server-only';
import { getAppwriteServerServices } from '@/lib/appwriteServer';
import type { Models } from 'node-appwrite';

export interface PlatformSettings {
  monthlyPriceText:string; annualPriceText:string; monthlyPriceAmount:string; annualPriceAmount:string; annualBadgeText:string;
  defaultTrialDays:number; platformInstapay:string; platformVodafoneCash:string; platformBankak:string; platformWhatsapp:string; updatedAt:string;
}
type SettingsRow=PlatformSettings & Models.Row;
const fallback:PlatformSettings={monthlyPriceText:process.env.NEXT_PUBLIC_MONTHLY_PRICE_TEXT||'',annualPriceText:process.env.NEXT_PUBLIC_ANNUAL_PRICE_TEXT||'',monthlyPriceAmount:'',annualPriceAmount:'',annualBadgeText:process.env.NEXT_PUBLIC_ANNUAL_BADGE_TEXT||'',defaultTrialDays:14,platformInstapay:process.env.NEXT_PUBLIC_PLATFORM_INSTAPAY||'',platformVodafoneCash:process.env.NEXT_PUBLIC_PLATFORM_VODAFONE_CASH||'',platformBankak:process.env.NEXT_PUBLIC_PLATFORM_BANKAK||'',platformWhatsapp:process.env.NEXT_PUBLIC_PLATFORM_WHATSAPP||'',updatedAt:''};
export async function getPlatformSettings():Promise<PlatformSettings>{try{const {tablesDB,databaseId}=getAppwriteServerServices();const row=await tablesDB.getRow<SettingsRow>(databaseId,'platform_settings','default');return {...fallback,...Object.fromEntries(Object.entries(row).filter(([,v])=>v!==null&&v!==undefined&&v!==''))} as PlatformSettings}catch{return fallback}}
