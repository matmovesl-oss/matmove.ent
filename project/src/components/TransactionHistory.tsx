import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import HistoryDateFilter from '@/components/HistoryDateFilter';
import { shareTransactionReceiptPdf } from '@/lib/pdfReceipt';
import { isWithinDateRange } from '../../shared/activity-date-range.js';
import {
  Share2,
  ArrowLeft,
  ArrowDownLeft,
  ArrowUpRight,
} from 'lucide-react';

import {
  transactionAmount,
  transactionDirection,
  transactionTitle,
} from '../../shared/transaction-display.js';

type Props = {
  transactions: any[];
  onSelect: (tx: any) => void;
  hasMore?: boolean;
  loadingMore?: boolean;
  historyError?: string;
  onLoadMore?: () => void;
};

export default function TransactionHistory({
  transactions,
  onSelect,
  hasMore = false,
  loadingMore = false,
  historyError = '',
  onLoadMore,
}: Props) {
  const [showAllTransactions, setShowAllTransactions] = useState(false);
  const [notice, setNotice] = useState('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');

  const rows = (
    Array.isArray(transactions)
      ? transactions
      : []
  ).filter(
    (transaction, index, list) =>
      transaction &&
      list.findIndex(
        item =>
          item.id === transaction.id &&
          item.amount?.currency ===
            transaction.amount?.currency
      ) === index
  );

  async function share(tx: any) {
    try {
      const result = await shareTransactionReceiptPdf(tx);
      setNotice(result === 'shared'
        ? 'Branded PDF receipt shared.'
        : 'Branded PDF receipt downloaded.');
    } catch (error: any) {
      if (error?.name !== 'AbortError') {
        setNotice(error instanceof Error ? error.message : 'Could not create the PDF receipt.');
      }
    }
  }

  const validDateRange = !(dateFrom && dateTo && dateFrom > dateTo);
  const dateFilterActive = Boolean(dateFrom || dateTo);
  const recent = !showAllTransactions;
  const dateRows = validDateRange ? rows.filter(tx => isWithinDateRange(
    tx.timestamp || tx.createTime || tx.createdAt || tx.created_at || tx.date,
    dateFrom,
    dateTo
  )) : [];
  const displayedRows = recent && !dateFilterActive ? dateRows.slice(0, 5) : dateRows;

  const transactionSection = (
    <section aria-label={showAllTransactions ? "All transactions" : "Recent transactions"} className={showAllTransactions ? "mm-history-fullscreen fixed inset-0 z-[10000] overflow-y-auto rounded-none border-0 bg-[#f1f6f4] px-4 pb-[calc(24px+env(safe-area-inset-bottom))] pt-[calc(18px+env(safe-area-inset-top))] sm:px-6" : "rounded-3xl border bg-white p-5"}>
      <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 items-start gap-3">
          {showAllTransactions&&<button type="button" aria-label="Back to wallet" onClick={()=>{setShowAllTransactions(false);setDateFrom('');setDateTo('');}} className="inline-flex min-h-10 shrink-0 items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 text-xs font-bold text-slate-700"><ArrowLeft size={15}/>Back</button>}
          <div><h3 className="text-lg font-bold">{showAllTransactions?'All transactions':'Transactions'}</h3><p className="mt-1 text-xs text-slate-500">{showAllTransactions?'Filter your complete, paginated ledger history by date.':'Your five most recent ledger entries.'}</p></div>
        </div>
        {!showAllTransactions&&(rows.length>0||hasMore)&&<button type="button" onClick={()=>setShowAllTransactions(true)} className="min-h-10 rounded-xl border border-sky-200 bg-sky-50 px-3 text-xs font-bold text-sky-800">View All <span className="ml-1 text-sky-600">{rows.length}{hasMore?'+':''}</span></button>}
      </div>

      {showAllTransactions&&<HistoryDateFilter fromDate={dateFrom} toDate={dateTo} onFromDateChange={setDateFrom} onToDateChange={setDateTo} filteredCount={dateRows.length} totalCount={rows.length} noun="transactions" />}

      {!rows.length && (
        <p className="py-5 text-center text-slate-500">
          {showAllTransactions&&hasMore?'No matching transactions in the loaded pages. Load more to search older records.':'No transactions found.'}
        </p>
      )}

      {notice && (
        <p
          role="status"
          className="mb-3 rounded-xl bg-blue-50 p-3"
        >
          {notice}
        </p>
      )}

      <div className="mm-motion-list space-y-3">
        {displayedRows.map(tx => {
          const direction = transactionDirection(tx);

          const date = new Date(
            tx.timestamp ||
            tx.createTime ||
            tx.createdAt ||
            tx.created_at ||
            tx.date
          );

          const dateLabel =
            Number.isNaN(date.getTime())
              ? 'Date not provided'
              : date.toLocaleString();

          const directionLabel =
            direction === 'credit'
              ? 'Received'
              : direction === 'debit'
              ? 'Sent'
              : 'Direction not provided';

          const iconColour =
            direction === 'credit'
              ? 'bg-emerald-100 text-emerald-700'
              : direction === 'debit'
              ? 'bg-rose-100 text-rose-700'
              : 'bg-slate-200';

          const amountColour =
            direction === 'credit'
              ? 'text-emerald-700'
              : direction === 'debit'
              ? 'text-rose-700'
              : 'text-slate-600';

          return (
            <article
              key={tx.id}
              className="flex items-center gap-3 rounded-2xl border bg-slate-50 p-4"
            >
              <button
                onClick={() => onSelect(tx)}
                className="flex min-w-0 flex-1 items-center gap-3 text-left"
              >
                <span
                  className={`rounded-full p-2 ${iconColour}`}
                >
                  {direction === 'credit' ? (
                    <ArrowDownLeft size={18} />
                  ) : (
                    <ArrowUpRight size={18} />
                  )}
                </span>

                <div className="min-w-0 flex-1">
                  <p className="break-words text-sm font-bold">
                    {transactionTitle(tx)}
                  </p>

                  <p className="mt-1 text-xs text-slate-500">
                    {dateLabel}
                  </p>

                  <p className="mt-1 text-xs text-slate-500">
                    {directionLabel}
                  </p>
                </div>

                <strong
                  className={`text-right text-sm ${amountColour}`}
                >
                  {transactionAmount(tx)}
                </strong>
              </button>

              <button
                aria-label="Share transaction receipt"
                onClick={() => void share(tx)}
                className="rounded-xl p-2 text-blue-600 hover:bg-blue-50"
              >
                <Share2 size={17} />
              </button>
            </article>
          );
        })}
      </div>

      {historyError&&<p role="alert" className="mt-3 rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800">{historyError}</p>}
      {showAllTransactions&&hasMore&&<button type="button" disabled={loadingMore} onClick={()=>onLoadMore?.()} className="mt-4 flex min-h-11 w-full items-center justify-center rounded-xl border border-slate-200 bg-white px-4 text-sm font-bold text-slate-700 disabled:cursor-not-allowed disabled:opacity-50">{loadingMore?'Loading older transactions…':'Load more transactions'}</button>}
      {showAllTransactions&&!hasMore&&rows.length>0&&!loadingMore&&<p className="mt-3 text-center text-xs text-slate-500">All available ledger records have been loaded ({rows.length.toLocaleString()}).</p>}
      <p className="mt-4 border-t pt-3 text-xs text-slate-500">
        Ledger history loads in verified 50-record pages for each linked currency account. Amounts marked + were received; amounts marked − were sent.
      </p>
    </section>
  );
  useEffect(()=>{
    if(!showAllTransactions)return;
    const previous=document.body.style.overflow;
    document.body.style.overflow='hidden';
    return()=>{document.body.style.overflow=previous;};
  },[showAllTransactions]);
  return showAllTransactions ? createPortal(transactionSection,document.body) : transactionSection;
}