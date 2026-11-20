import { useState } from 'react';
import { Link } from 'react-router-dom';
import { assetUrl } from '../api';

export function hasPhoto(url) {
  return !!url && url !== 'null' && url !== 'undefined';
}

// size: the largest the avatar is shown at, so the API can send a small image
export function PlayerAvatar({ player, className = '', size = 200, eager = false }) {
  const [broken, setBroken] = useState(false);
  const initials = (player.name || '?').split(' ').map((n) => n[0]).slice(0, 2).join('');
  if (hasPhoto(player.photo_url) && !broken) {
    return <img className={className} src={assetUrl(player.photo_url, size)} alt={player.name} width={size} height={size} loading={eager ? 'eager' : 'lazy'} fetchpriority={eager ? 'high' : undefined} decoding="async" onError={() => setBroken(true)} />;
  }
  return <div className={`player-photo-placeholder ${className}`}>{initials}</div>;
}

// One squad member: photo, shirt number with the name, role and team duties. The whole card opens the profile.
export default function PlayerCard({ player }) {
  const duties = [player.is_captain && 'Captain', player.is_vice_captain && 'Vice-captain', player.is_wicketkeeper && 'Wicketkeeper'].filter(Boolean);
  return (
    <Link to={`/players/${player.id}`} className="card player-card">
      <PlayerAvatar player={player} className="pc-avatar" />
      <h3>{player.jersey_number ? <span className="pc-no">{player.jersey_number}</span> : null}{player.name}</h3>
      <span className="pc-role">{player.role}</span>
      {duties.length > 0 && <span className="pc-duty">{duties.join(' · ')}</span>}
    </Link>
  );
}
