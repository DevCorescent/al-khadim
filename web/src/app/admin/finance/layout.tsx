import FinanceNav from './_components/FinanceNav';

export default function FinanceLayout({ children }: { children: React.ReactNode }) {
  return (
    <div>
      <FinanceNav />
      {children}
    </div>
  );
}
