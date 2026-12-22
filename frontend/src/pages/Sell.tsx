import StartSellingBanner from "../components/StartSellingBanner";

export default function Sell() {
  return (
    <div className="max-w-5xl mx-auto px-4 py-12">
      <div className="text-center mb-8">
        <h1 className="font-display font-bold text-2xl mb-2">Sell Products &amp; Services on BharathMart</h1>
        <p className="text-sm text-gray-500 dark:text-dark-textMuted max-w-xl mx-auto">
          Reach thousands of buyers actively searching for what you manufacture, trade, or supply — free to list.
        </p>
      </div>
      <StartSellingBanner />
    </div>
  );
}
