import coaLlc from './coa-llc.json';
import coaCCorp from './coa-c-corp.json';
import coaSCorp from './coa-s-corp.json';
import coaNonprofit from './coa-nonprofit.json';

export type CoaTemplate = {
  code: string;
  name: string;
  accountType: string;
  accountSubType: string;
  normalBalance: 'debit' | 'credit';
  isSystemAccount: boolean;
  description: string;
  parentCode: string | null;
  tags: string[];
};

export const COA_TEMPLATES = {
  llc: coaLlc as CoaTemplate[],
  c_corp: coaCCorp as CoaTemplate[],
  s_corp: coaSCorp as CoaTemplate[],
  nonprofit: coaNonprofit as CoaTemplate[],
} as const;

export type EntityType = keyof typeof COA_TEMPLATES;
