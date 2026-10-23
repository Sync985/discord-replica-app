import { AuthProvider, useAuth } from './AuthContext.jsx'
import AuthPage from './pages/AuthPage.jsx'
import MainApp from './pages/MainApp.jsx'

function Router() {
  const { isAuth } = useAuth()
  return isAuth ? <MainApp /> : <AuthPage />
}

export default function App() {
  return (
    <AuthProvider>
      <Router />
    </AuthProvider>
  )
}
