import {
  CalendarCheck,
  Cloud,
  FileText,
  HelpCircle,
  Landmark,
  Wallet,
  X,
} from 'lucide-react';

export interface HelpModalProps {
  onClose: () => void;
}

const ROUTINE_ITEMS = [
  {
    icon: CalendarCheck,
    badge: '1-ше число',
    title: 'Платіж по іпотеці єОселя',
    body: 'Перейдіть у «Кредити», відмітьте поточний платіж як сплачений та зафіксуйте фактичний курс USD для точного обліку валютної економії.',
    accent: 'text-rose-600 bg-rose-500/10 dark:text-rose-400',
  },
  {
    icon: CalendarCheck,
    badge: '21-ше число',
    title: 'Платіж по автокредиту Suzuki',
    body: 'У розділі «Кредити» відмітьте черговий платіж по Suzuki. Якщо автокредит наближається до закриття, перевірте перенаправлення платежу в «Симуляторі».',
    accent: 'text-orange-600 bg-orange-500/10 dark:text-orange-400',
  },
  {
    icon: FileText,
    badge: 'Щомісяця',
    title: 'Імпорт PDF виписки Укрсиббанку',
    body: 'Завантажте «Список операцій.pdf» з UKRSIB online у розділі «Бюджет» → «Імпорт PDF (Укрсиб)». Відхилені операції та дублікати пропускаються автоматично; виписки можуть перетинатися за датами.',
    accent: 'text-emerald-600 bg-emerald-500/10 dark:text-emerald-400',
  },
  {
    icon: Landmark,
    badge: 'Після угод / купонів',
    title: 'Імпорт PDF-звіту брокера ICU',
    body: 'У розділі «ОВДП» натисніть «Імпорт PDF-звіту ICU» та оберіть «ЗВІТ ТОРГОВЦЯ». Додаються лише нові купівлі (з автокурсом НБУ), підтверджуються купони з Розділу 4 та оновлюється ліміт інвестування з Розділу 6.',
    accent: 'text-indigo-600 bg-indigo-500/10 dark:text-indigo-400',
  },
  {
    icon: Wallet,
    badge: 'За фактом',
    title: 'Облік валютної готівки',
    body: 'Усі купівлі чи продажі готівкових USD/EUR фіксуйте у «Портфель → Готівка» із фактичним курсом обміну, щоб чистий капітал і подушка безпеки залишалися точними.',
    accent: 'text-sky-600 bg-sky-500/10 dark:text-sky-400',
  },
  {
    icon: Cloud,
    badge: 'Синхронізація',
    title: 'Правила Google Drive Sync',
    body: 'Дані зберігаються локально в IndexedDB та автоматично синхронізуються з вашим Google Drive (appDataFolder). Перед редагуванням на іншому пристрої переконайтеся, що статус у шапці — «Синхр.». У разі конфлікту оберіть актуальнішу версію у модальному вікні.',
    accent: 'text-teal-600 bg-teal-500/10 dark:text-teal-400',
  },
];

export function HelpModal({ onClose }: HelpModalProps) {
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="help-modal-title"
    >
      <div className="max-h-[90vh] w-full max-w-xl overflow-y-auto rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-center justify-between border-b border-slate-200 pb-3.5 dark:border-slate-800">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-500/15 text-emerald-600 dark:text-emerald-400">
              <HelpCircle className="h-5 w-5" />
            </div>
            <div>
              <h2
                id="help-modal-title"
                className="text-base font-semibold text-slate-900 dark:text-white"
              >
                Щомісячний чеклист FinCore
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Коротка інструкція з ведення бюджету, ОВДП та синхронізації
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Закрити"
            className="flex h-9 w-9 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="mt-4 space-y-3">
          {ROUTINE_ITEMS.map((item) => {
            const Icon = item.icon;
            return (
              <div
                key={item.title}
                className="flex items-start gap-3 rounded-xl border border-slate-200/80 bg-slate-50/70 p-3.5 dark:border-slate-800 dark:bg-slate-800/40"
              >
                <div
                  className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${item.accent}`}
                >
                  <Icon className="h-4.5 w-4.5" />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-semibold text-slate-900 dark:text-white">
                      {item.title}
                    </span>
                    <span className="rounded-full bg-slate-200/80 px-2 py-0.5 text-[10px] font-semibold text-slate-700 dark:bg-slate-700 dark:text-slate-200">
                      {item.badge}
                    </span>
                  </div>
                  <p className="mt-1 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                    {item.body}
                  </p>
                </div>
              </div>
            );
          })}
        </div>

        <div className="mt-5 flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[42px] rounded-xl bg-emerald-600 px-5 py-2 text-sm font-semibold text-white transition hover:bg-emerald-500"
          >
            Зрозуміло
          </button>
        </div>
      </div>
    </div>
  );
}
