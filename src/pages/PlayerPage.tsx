import React, { useEffect, useRef, useState } from 'react';
import { useParams, useSearchParams } from 'react-router-dom';
import { AnalysisSession, GameAnalysisResult, GameMetadata } from '../types/chess';
import { GameAnalysisSummary, PlayerIdentity } from '../types/playerIntelligence';
import { storageService } from '../storage/indexedDb';
import { PlayerIdentityService } from '../services/playerIdentityService';
import { PlayerDirectoryView } from '../components/PlayerIntelligence/PlayerDirectoryView';
import { PlayerProfileView } from '../components/PlayerIntelligence/PlayerProfileView';

export const PlayerPage: React.FC = () => {
  const { playerId: paramPlayerId } = useParams<{ playerId?: string }>();
  const [searchParams] = useSearchParams();

  const queryPlayerId = searchParams.get('playerId') || undefined;
  const queryUsername = searchParams.get('username') || undefined;
  const requestedPlayerId = paramPlayerId || queryPlayerId;
  const isProfileView = Boolean(requestedPlayerId || queryUsername);

  const [players, setPlayers] = useState<PlayerIdentity[]>([]);
  const [games, setGames] = useState<GameMetadata[]>([]);
  const [summaries, setSummaries] = useState<GameAnalysisSummary[]>([]);
  const [sessions, setSessions] = useState<AnalysisSession[]>([]);
  const [resultsMap, setResultsMap] = useState<Map<string, GameAnalysisResult>>(new Map());
  const [isLoading, setIsLoading] = useState(true);
  const mountedRef = useRef(true);

  const loadDirectoryOnly = async () => {
    await storageService.migrateExistingResultsToSummaries();
    const [loadedGames, loadedSummaries] = await Promise.all([
      storageService.getAllGames(),
      storageService.getAllGameSummaries(),
    ]);
    const discovered = await PlayerIdentityService.discoverLocalProfiles(loadedGames, loadedSummaries);
    if (!mountedRef.current) return;
    setPlayers(discovered);
    setGames(loadedGames);
    setSummaries(loadedSummaries);
    setIsLoading(false);
  };

  const loadProfileData = async () => {
    await storageService.migrateExistingResultsToSummaries();
    const [loadedGames, loadedResults, loadedSummaries, loadedSessions] = await Promise.all([
      storageService.getAllGames(),
      storageService.getAllAnalysisResults(),
      storageService.getAllGameSummaries(),
      storageService.getAllSessions(),
    ]);
    const discovered = await PlayerIdentityService.discoverLocalProfiles(loadedGames, loadedSummaries);
    if (!mountedRef.current) return;

    const map = new Map<string, GameAnalysisResult>();
    loadedResults.forEach((r) => map.set(r.gameId, r));

    setPlayers(discovered);
    setGames(loadedGames);
    setSummaries(loadedSummaries);
    setSessions([...loadedSessions].sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || '')));
    setResultsMap(map);
    setIsLoading(false);
  };

  useEffect(() => {
    mountedRef.current = true;
    setIsLoading(true);
    if (isProfileView) {
      void loadProfileData();
    } else {
      void loadDirectoryOnly();
    }
    return () => {
      mountedRef.current = false;
    };
  }, [isProfileView, requestedPlayerId, queryUsername]);

  useEffect(() => {
    let timer: number | null = null;
    const unsub = storageService.subscribe(() => {
      if (timer !== null) window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        if (isProfileView) {
          void loadProfileData();
        } else {
          void loadDirectoryOnly();
        }
      }, 250);
    });
    return () => {
      unsub();
      if (timer !== null) window.clearTimeout(timer);
    };
  }, [isProfileView, requestedPlayerId, queryUsername]);

  if (!isProfileView) {
    return (
      <PlayerDirectoryView
        players={players}
        isLoading={isLoading}
        onDirectoryChanged={loadDirectoryOnly}
      />
    );
  }

  return (
    <PlayerProfileView
      requestedPlayerId={requestedPlayerId}
      requestedUsername={queryUsername}
      players={players}
      games={games}
      summaries={summaries}
      sessions={sessions}
      resultsMap={resultsMap}
      isLoading={isLoading}
      onRefresh={loadProfileData}
    />
  );
};
