import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, ChevronRight, Leaf, Award, Shield, Truck } from 'lucide-react';
import { useQuery } from '@tanstack/react-query';
import { productService } from '../../services/product.service';
import api from '../../services/api';
import ProductCard from '../../components/product/ProductCard';
import type { Category } from '../../types';
import { IMG, useFallback } from '../../config/images';

const categories = [
  { name: 'Pottery & Ceramics', slug: 'pottery-ceramics', emoji: '🏺', image: IMG.catPottery },
  { name: 'Wooden Crafts', slug: 'wooden-crafts', emoji: '🪵', image: IMG.catWood },
  { name: 'Brass & Metal', slug: 'metal-crafts', emoji: '🔔', image: IMG.catBrass },
  { name: 'Home Décor', slug: 'home-decor', emoji: '🏠', image: IMG.catDecor },
  { name: 'Handwoven', slug: 'handwoven', emoji: '🧺', image: IMG.catHandwoven },
  { name: 'Art & Wall Décor', slug: 'art-wall-decor', emoji: '🎨', image: IMG.catArt },
];

// Hero quick-links: hover/focus previews the craft in the small card, click opens that category in the shop
const heroCrafts = [
  { label: 'Pottery', slug: 'pottery-ceramics', image: IMG.catPottery },
  { label: 'Woodcraft', slug: 'wooden-crafts', image: IMG.catWood },
  { label: 'Brass', slug: 'metal-crafts', image: IMG.catBrass },
  { label: 'Handwoven', slug: 'handwoven', image: IMG.catHandwoven },
];

const collections = [
  { title: 'Handmade for Your Home', desc: 'Artisan pieces that bring warmth to every space', href: '/shop?featured=true', img: IMG.colHome },
  { title: 'Made in India', desc: 'Celebrating regional craft traditions from across the country', href: '/shop', img: IMG.colIndia },
  { title: 'Thoughtful Gifting', desc: 'Meaningful, handcrafted gifts for every occasion', href: '/shop', img: IMG.colGifting },
];

export default function HomePage() {
  const [activeCraft, setActiveCraft] = useState(0);
  const craft = heroCrafts[activeCraft];
  const { data: featuredData } = useQuery({
    queryKey: ['products', 'featured'],
    queryFn: () => productService.list({ featured: true, limit: 8 }),
  });

  return (
    <div>
      {/* Hero — merged with the navbar (header floats over this same cream surface) */}
      <section className="fabric-bg relative overflow-hidden pt-16">
        <div aria-hidden className="absolute inset-0 pointer-events-none bg-[radial-gradient(ellipse_50%_60%_at_24%_55%,rgba(242,235,220,0.85),transparent_72%),radial-gradient(ellipse_14%_28%_at_90%_58%,rgba(242,235,220,0.8),transparent_75%)]" />
        <div className="relative max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 grid lg:grid-cols-2 gap-10 lg:gap-6 items-center min-h-[calc(100vh-4rem)] py-10 lg:py-6">

          {/* Copy */}
          <div className="animate-fade-up order-1 pl-4 sm:pl-8 lg:pl-12">
            <p className="text-xs tracking-[0.25em] uppercase text-earth-500 font-bold mb-5">Directly from India's artisans</p>
            <h1 className="font-serif text-4xl sm:text-5xl xl:text-6xl font-semibold text-earth-700 leading-[1.1] mb-6">
              Tradition, <br className="hidden sm:block" />
              <span className="italic text-forest-600">Crafted</span><br className="hidden sm:block" />
              <span className="italic text-forest-600">for Today.</span>
            </h1>
            <p className="text-earth-600 text-base md:text-lg max-w-md leading-relaxed mb-9">
              Discover India's finest handmade products, directly from the artisans who craft them with generations of skill and passion.
            </p>
            <div className="flex flex-wrap items-center gap-5">
              <Link to="/shop" className="inline-flex items-center gap-3 bg-earth-700 text-cream-50 hover:bg-forest-600 transition-colors rounded-full pl-7 pr-3 py-3 text-sm font-medium">
                Shop Handicrafts
                <span className="w-8 h-8 rounded-full bg-cream-50 text-earth-700 flex items-center justify-center"><ArrowRight size={16} /></span>
              </Link>
              <Link to="/artisans" className="text-sm font-medium text-earth-700 underline underline-offset-8 decoration-earth-200 hover:decoration-forest-600 hover:text-forest-600 transition-colors">
                Meet the Artisans
              </Link>
            </div>
          </div>

          {/* Image composition */}
          <div className="relative order-2 h-[420px] sm:h-[520px] lg:h-[600px] animate-fade-up" style={{ animationDelay: '0.15s' }}>
            {/* Arch */}
            <div className="absolute left-[14%] sm:left-[18%] top-0 w-[58%] sm:w-[56%] h-[90%] rounded-t-[999px] rounded-b-3xl overflow-hidden bg-earth-100 shadow-xl">
              <img src={IMG.hero} data-src={IMG.hero} onError={useFallback} alt="Handmade crafts at an Indian artisan market" className="w-full h-full object-cover" />
            </div>
            {/* Round inset */}
            <div className="absolute left-0 bottom-[2%] w-[36%] aspect-square rounded-full overflow-hidden border-[6px] border-cream-100 shadow-lg">
              <img src={IMG.catPottery} data-src={IMG.catPottery} onError={useFallback} alt="Ceramic vases" className="w-full h-full object-cover" />
            </div>
            {/* Small card + category list */}
            <div className="absolute right-0 top-[6%] w-[24%] sm:w-[26%]">
              <Link
                to={`/shop?categorySlug=${craft.slug}`}
                aria-label={`Shop ${craft.label}`}
                className="group block aspect-[3/4] rounded-xl overflow-hidden shadow-lg border-4 border-cream-100 relative"
              >
                <img
                  key={craft.slug}
                  src={craft.image}
                  data-src={craft.image}
                  onError={useFallback}
                  alt={craft.label}
                  className="w-full h-full object-cover animate-fade-up transition-transform duration-500 group-hover:scale-105"
                />
                <span className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-earth-700/80 to-transparent px-2 pb-2 pt-6 text-cream-50 text-xs font-medium flex items-center gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
                  Shop {craft.label} <ArrowRight size={12} />
                </span>
              </Link>
              <ul className="hidden sm:block mt-5 space-y-1 text-sm">
                {heroCrafts.map((c, i) => (
                  <li key={c.slug}>
                    <Link
                      to={`/shop?categorySlug=${c.slug}`}
                      onMouseEnter={() => setActiveCraft(i)}
                      onFocus={() => setActiveCraft(i)}
                      className={`flex items-center gap-2 py-1 transition-all duration-200 ${
                        i === activeCraft ? 'text-earth-700 font-medium' : 'text-earth-500 hover:text-earth-700 pl-7'
                      }`}
                    >
                      {i === activeCraft && <span className="w-5 h-px bg-earth-700" />}
                      {c.label}
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </div>
      </section>

      {/* Trust badges */}
      <section className="bg-forest-600 py-6">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
            {[
              { icon: Leaf, label: 'Sustainably Sourced' },
              { icon: Award, label: 'Verified Artisans' },
              { icon: Shield, label: 'Secure Payments' },
              { icon: Truck, label: 'Pan-India Delivery' },
            ].map(({ icon: Icon, label }) => (
              <div key={label} className="flex items-center gap-2 text-cream-100 justify-center">
                <Icon size={18} className="text-gold-300" />
                <span className="text-sm font-medium">{label}</span>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Categories */}
      <section className="py-16 md:py-20 max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="text-center mb-10">
          <h2 className="section-title">Explore by Craft</h2>
          <p className="section-subtitle max-w-xl mx-auto">
            Each category celebrates a unique tradition of Indian craftsmanship
          </p>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-4">
          {categories.map((cat) => (
            <Link
              key={cat.slug}
              to={`/shop?categorySlug=${cat.slug}`}
              className="group text-center"
            >
              <div className="aspect-square rounded-2xl overflow-hidden mb-3 bg-cream-100 product-img-zoom border border-earth-100 shadow-sm group-hover:shadow-lg group-hover:-translate-y-1 transition-all duration-300">
                <img src={cat.image} data-src={cat.image} onError={useFallback} alt={cat.name} className="w-full h-full object-cover" loading="lazy" />
              </div>
              <p className="text-sm font-medium text-earth-700 group-hover:text-forest-600 transition-colors leading-tight">{cat.name}</p>
            </Link>
          ))}
        </div>
      </section>

      {/* Featured Products */}
      <section className="py-16 md:py-20 bg-cream-100">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="flex items-end justify-between mb-10">
            <div>
              <h2 className="section-title">Featured Products</h2>
              <p className="section-subtitle">Handpicked pieces by our artisans</p>
            </div>
            <Link to="/shop" className="hidden sm:flex items-center gap-1 text-sm font-medium text-forest-600 hover:text-forest-700">
              View all <ChevronRight size={16} />
            </Link>
          </div>

          {featuredData?.products.length ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
              {featuredData.products.map((product) => (
                <ProductCard key={product.id} product={product} />
              ))}
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
              {[...Array(4)].map((_, i) => (
                <div key={i} className="card">
                  <div className="aspect-square skeleton" />
                  <div className="p-4 space-y-2">
                    <div className="h-3 skeleton rounded w-3/4" />
                    <div className="h-4 skeleton rounded" />
                    <div className="h-3 skeleton rounded w-1/2" />
                  </div>
                </div>
              ))}
            </div>
          )}

          <div className="text-center mt-8 sm:hidden">
            <Link to="/shop" className="btn-secondary inline-flex items-center gap-2">View all products <ChevronRight size={16} /></Link>
          </div>
        </div>
      </section>

      {/* Our Philosophy */}
      <section className="py-16 md:py-20 bg-forest-600 text-white" id="philosophy">
        <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 text-center">
          <p className="text-gold-300 text-sm tracking-widest uppercase font-medium mb-4">Our Philosophy</p>
          <h2 className="font-serif text-3xl md:text-4xl font-bold text-white mb-6">
            Craft is living heritage
          </h2>
          <p className="text-cream-200 text-base md:text-lg leading-relaxed mb-6">
            India's artisans carry centuries of knowledge in their hands. Each piece they create is not merely a product — it is a practice, a story, an act of cultural preservation. KarigarCo. exists to ensure that this heritage thrives, that artisans earn a dignified livelihood, and that the people who value handmade work can find it, understand it, and cherish it.
          </p>
          <p className="text-cream-300 text-sm leading-relaxed">
            We work directly with craftspeople across India's craft clusters — connecting their workshops to customers who care.
          </p>
        </div>
      </section>

      {/* Collections */}
      <section className="py-16 md:py-20 max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="text-center mb-10">
          <h2 className="section-title">Curated Collections</h2>
          <p className="section-subtitle">Thoughtfully assembled for your home and life</p>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          {collections.map((col) => (
            <Link key={col.title} to={col.href} className="group relative overflow-hidden rounded-2xl aspect-[4/3] block shadow-sm hover:shadow-xl transition-shadow duration-300">
              <img src={col.img} data-src={col.img} onError={useFallback} alt={col.title} className="w-full h-full object-cover transition-transform duration-500 group-hover:scale-105" loading="lazy" />
              <div className="absolute inset-0 bg-gradient-to-t from-earth-800/80 via-earth-800/20 to-transparent" />
              <div className="absolute bottom-0 p-5">
                <h3 className="font-serif text-xl font-semibold text-white mb-1">{col.title}</h3>
                <p className="text-cream-200 text-sm">{col.desc}</p>
                <span className="inline-flex items-center gap-1 text-gold-300 text-xs font-medium mt-2 opacity-0 translate-y-1 group-hover:opacity-100 group-hover:translate-y-0 transition-all duration-300">Explore <ArrowRight size={12} /></span>
              </div>
            </Link>
          ))}
        </div>
      </section>

      {/* How it works */}
      <section className="py-16 md:py-20 bg-cream-100">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="text-center mb-10">
            <h2 className="section-title">How It Works</h2>
            <p className="section-subtitle">A simple, transparent process from artisan to your home</p>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-4 gap-8">
            {[
              { step: '01', title: 'Discover', desc: 'Browse thousands of authentic handmade products from verified artisans across India.' },
              { step: '02', title: 'Learn', desc: 'Read each artisan\'s story — where they come from, how they craft, what materials they use.' },
              { step: '03', title: 'Purchase', desc: 'Order securely with Indian payment options. Free shipping above ₹999.' },
              { step: '04', title: 'Cherish', desc: 'Receive your handcrafted piece, carefully packed by the artisan who made it.' },
            ].map(({ step, title, desc }) => (
              <div key={step} className="text-center bg-white rounded-2xl p-6 border border-earth-100 shadow-sm hover:shadow-md hover:-translate-y-1 transition-all duration-300">
                <div className="w-14 h-14 rounded-full bg-forest-600 text-white flex items-center justify-center font-serif text-xl font-bold mx-auto mb-4">
                  {step}
                </div>
                <h3 className="font-serif text-lg font-semibold text-earth-700 mb-2">{title}</h3>
                <p className="text-sm text-earth-500 leading-relaxed">{desc}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* CTA */}
      <section className="py-16 md:py-20 max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="bg-cream-200 rounded-2xl p-10 md:p-16 text-center border border-earth-100">
          <h2 className="section-title mb-4">Are you a craftsperson or artisan?</h2>
          <p className="section-subtitle max-w-xl mx-auto mb-8">
            Join KarigarCo. and reach thousands of customers who value authentic, handmade work. Set up your digital storefront in minutes.
          </p>
          <Link to="/become-seller" className="btn-primary inline-flex items-center gap-2 text-base px-8 py-4">
            Become a Seller <ArrowRight size={18} />
          </Link>
        </div>
      </section>
    </div>
  );
}
