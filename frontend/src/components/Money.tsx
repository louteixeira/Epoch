import { useMoney } from '@/lib/currency';

// An amount in the installation's currency: <Money amount={2.4} />
const Money = ({ amount }: { amount: number }) => <>{useMoney().format(amount)}</>;

export default Money;
