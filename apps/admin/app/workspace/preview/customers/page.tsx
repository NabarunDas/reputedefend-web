import { PageHeader } from "../../../ui"

export const metadata = { title: "Synthetic customers" }

export default function SyntheticCustomers() {
  return <section className="page">
    <PageHeader title="Customers" description="Synthetic customer 360. A customer can hold ProfileRelaunch, Guard and Telloya together. Records are not duplicated." />
    <div className="table-scroll" role="region" aria-label="Synthetic customers" tabIndex={0}>
      <table>
        <caption>Synthetic customers</caption>
        <thead><tr><th scope="col">Customer</th><th scope="col">Business</th><th scope="col">Products</th></tr></thead>
        <tbody>
          <tr><td>James Carter</td><td>ABC Plumbing, Gloucester</td><td>Telloya</td></tr>
          <tr><td>Priya Shah</td><td>Hartley Garage, Gloucester</td><td>Relaunch Guard and Telloya</td></tr>
          <tr><td>Helen Ward</td><td>City Dental, Cheltenham</td><td>ProfileRelaunch Guided</td></tr>
        </tbody>
      </table>
    </div>
  </section>
}
