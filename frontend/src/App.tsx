import Login from './pages/Login'
import { BrowserRouter, Routes, Route } from 'react-router'
import Dashboard from './pages/Dashboard'
import Statistics from './pages/Statistics'
import TopArtists from './pages/TopArtists'
import TopTracks from './pages/TopTracks'
import TopGenres from './pages/TopGenres'
import Friends from './pages/Friends'
import FriendsInvite from './pages/FriendsInvite'
import Wrapped from './pages/Wrapped'

function App() {

  return (
    <BrowserRouter>
      <Routes>
        <Route path="/" element={<Login />} />
        <Route path="/login" element={<Login />} />
        <Route path="/dashboard" element={<Dashboard />} />
        <Route path="/top-artists" element={<TopArtists />} />
        <Route path="/top-tracks" element={<TopTracks />} />
        <Route path="/top-genres" element={<TopGenres />} />
        <Route path="/stats" element={<Statistics />} />
        <Route path="/wrapped" element={<Wrapped />} />
        <Route path="/friends" element={<Friends />} />
        <Route path="/friends/invite/:token" element={<FriendsInvite />} />
      </Routes>
    </BrowserRouter>
    
  )
}

export default App
