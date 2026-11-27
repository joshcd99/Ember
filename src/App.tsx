import { BrowserRouter, Routes, Route } from "react-router-dom"
import { AuthProvider } from "@/contexts/AuthContext"
import { DataProvider } from "@/contexts/DataContext"
import { ScenarioProvider } from "@/contexts/ScenarioContext"
import { AuthGuard } from "@/components/AuthGuard"
import { Layout } from "@/components/Layout"
import { Dashboard } from "@/pages/Dashboard"
import { Debts } from "@/pages/Debts"
import { Income } from "@/pages/Income"
import { Bills } from "@/pages/Bills"
import { Checkin } from "@/pages/Checkin"
import { Calendar } from "@/pages/Calendar"
import { Scenarios } from "@/pages/Scenarios"
import { Settings } from "@/pages/Settings"
import { Review } from "@/pages/Review"
import { Transactions } from "@/pages/Transactions"
import { FiftyThirtyTwenty } from "@/pages/FiftyThirtyTwenty"

export default function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <AuthGuard>
          <DataProvider>
            <ScenarioProvider>
            <Routes>
              <Route element={<Layout />}>
                <Route path="/" element={<Dashboard />} />
                <Route path="/debts" element={<Debts />} />
                <Route path="/income" element={<Income />} />
                <Route path="/bills" element={<Bills />} />
                <Route path="/checkin" element={<Checkin />} />
                <Route path="/calendar" element={<Calendar />} />
                <Route path="/transactions" element={<Transactions />} />
                <Route path="/scenarios" element={<Scenarios />} />
                <Route path="/balance" element={<FiftyThirtyTwenty />} />
                <Route path="/settings" element={<Settings />} />
                <Route path="/review" element={<Review />} />
              </Route>
            </Routes>
            </ScenarioProvider>
          </DataProvider>
        </AuthGuard>
      </AuthProvider>
    </BrowserRouter>
  )
}
