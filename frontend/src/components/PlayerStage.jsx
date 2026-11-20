import { useRef, useState } from 'react';
import { assetUrl } from '../api';
import { reducedMotion } from '../motion';
import { PlayerAvatar, hasPhoto } from './PlayerCard';

// The top of a player's profile: photo (or intro clip), name, role, duties and playing styles.
// The intro clip (the player walks toward the camera and folds their arms, like a TV team intro)
// plays once and stays on its last frame, then the broadcast-style name plate slides in.
export default function PlayerStage({ player }) {
  const video = hasPhoto(player.intro_video_url) ? assetUrl(player.intro_video_url) : null;
  const poster = hasPhoto(player.photo_url) ? assetUrl(player.photo_url, 800) : undefined;
  const videoRef = useRef(null);
  const [played, setPlayed] = useState(reducedMotion());
  const duties = [player.is_captain && 'Captain', player.is_vice_captain && 'Vice-captain', player.is_wicketkeeper && 'Wicketkeeper'].filter(Boolean);

  function replay() {
    if (!videoRef.current) return;
    videoRef.current.currentTime = 0;
    videoRef.current.play().catch(() => {});
    setPlayed(false);
  }

  return (
    <section className="stage">
      <div className={`stage-figure ${played ? 'played' : ''}`}>
        {video ? (
          <div className="stage-clip">
            <video ref={videoRef} className="stage-video" src={video} poster={poster} muted playsInline preload="auto"
              autoPlay={!reducedMotion()} controls={reducedMotion()} onEnded={() => setPlayed(true)} />
            <div className="stage-plate" aria-hidden={!played}>
              {player.jersey_number != null && <span className="plate-no">{player.jersey_number}</span>}
              <span className="plate-text">
                <strong>{player.name}</strong>
                <span>{player.role}{duties.length ? ` · ${duties[0]}` : ''}</span>
              </span>
            </div>
          </div>
        ) : (
          <PlayerAvatar player={player} className="stage-avatar" size={400} eager />
        )}
      </div>

      <div className="stage-info">
        <h1 className="stage-name">
          {player.jersey_number != null && <span className="stage-no">{player.jersey_number}</span>}
          {player.name}
        </h1>
        <p className="stage-role">{[player.role, ...duties].join(' · ')}</p>
        {player.bio && <p className="stage-bio">{player.bio}</p>}
        <dl className="stage-styles">
          {player.batting_style && <><dt>Batting</dt><dd>{player.batting_style}</dd></>}
          {player.bowling_style && <><dt>Bowling</dt><dd>{player.bowling_style}</dd></>}
          {player.fielding_notes && <><dt>Fielding</dt><dd>{player.fielding_notes}</dd></>}
        </dl>
        {video && <button type="button" className="stage-replay" onClick={replay}>Replay intro</button>}
      </div>
    </section>
  );
}
