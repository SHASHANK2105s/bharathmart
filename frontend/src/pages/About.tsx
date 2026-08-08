export default function About() {
  return (
    <div className="max-w-3xl mx-auto px-4 py-12">
      <div className="card p-8">
        <h1 className="font-display font-bold text-2xl mb-4">About BharathMart</h1>
        <p className="text-sm text-brand-text/80 leading-relaxed mb-4">
          BharathMart connects buyers with verified manufacturers, traders, and wholesalers across India.
          Sellers list their catalog once and reach buyers actively searching for what they make; buyers
          compare options and send a single inquiry to get quotes instead of cold-calling suppliers one by one.
        </p>
        <p className="text-sm text-brand-text/80 leading-relaxed">
          <span className="font-semibold text-brand-blue">India Manufactures.</span>{" "}
          <span className="font-semibold text-brand-red">BharathMart Connects.</span>
        </p>
      </div>
    </div>
  );
}
