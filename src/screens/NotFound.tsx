import { Link } from 'react-router-dom';
import { Button } from '../components/Button';

export default function NotFound() {
  return (
    <div className="flex min-h-[70dvh] flex-col items-center justify-center gap-4 px-6 text-center">
      <div className="text-6xl">🃏</div>
      <h1 className="text-xl text-gold-gradient">Wrong gully, boss</h1>
      <p className="text-sm text-dusty">That page doesn’t exist. Let’s get you back to the table.</p>
      <Link to="/">
        <Button>Go home</Button>
      </Link>
    </div>
  );
}
