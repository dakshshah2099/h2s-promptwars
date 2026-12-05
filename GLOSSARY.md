# MedPulse AI Supply Intelligence

Canonical domain language for the medicine supply-chain forecasting, expiry risk, redistribution, and procurement context.

## Core Entities

**Facility**:
A healthcare site (`CLINIC`, `HOSPITAL`, or `DEPOT`) that holds **Batches**, records daily consumption, and participates in **Transfer Proposals**.
_Avoid_: Location, branch, warehouse, node

**Medicine**:
A pharmaceutical SKU tracked across the network with criticality, cold-chain requirement, unit cost, and supplier lead time.
_Avoid_: Drug, item, product, SKU

**Batch**:
A quantity of a single **Medicine** at a **Facility** sharing one `expiryDay`.
_Avoid_: Lot, stock item, parcel

**Transport Route**:
A directed link between two **Facilities** specifying distance, transit days, maximum transfer units, cost per unit, and cold-chain capability.
_Avoid_: Lane, edge, corridor

## Inventory & Risk Quantities

**On-Hand Stock**:
Total non-expired units across all **Batches** of a **Medicine** at a **Facility**.
_Avoid_: Current inventory, physical stock, balance

**At-Risk Stock**:
Units within a **Batch** that will remain unconsumed when `expiryDay` is reached under projected demand.
_Avoid_: Expiring stock, dead stock, spoilage

**Usable Stock**:
**On-Hand Stock** minus **At-Risk Stock**—units that can actually be consumed before expiring.
_Avoid_: Effective stock, net inventory

**Surplus Stock**:
**On-Hand Stock** exceeding a **Facility**'s safety coverage horizon, or any **At-Risk Stock** eligible for rescue before local expiry.
_Avoid_: Excess inventory, overstock

**Donor Safety Floor**:
The minimum days of projected demand retained at a donor **Facility** on non-expiring **Batches** during redistribution.
_Avoid_: Reserve, buffer limit

## Supply-Chain Actions

**Transfer Proposal**:
A system-generated recommendation to move specific **Batch** units from a donor **Facility** to a recipient **Facility** over a **Transport Route**.
_Avoid_: Reallocation request, stock move

**In-Transit Shipment**:
Units deducted from a donor **Facility**'s **Batches** upon approval of a **Transfer Proposal**, awaiting arrival at the recipient **Facility** after `transitDays`.
_Avoid_: Pending delivery, active transfer

**Procurement Recommendation**:
A purchase order suggestion generated when a **Facility**'s net position—after **In-Transit Shipments** and pending **Transfer Proposals**—falls below its reorder point.
_Avoid_: Restock alert, buy order

**Decision Briefing**:
A structured causal explanation detailing why a stockout or expiry risk occurs, which **Facilities** and **Batches** are affected, and the quantified impact of the recommended action.
_Avoid_: AI insight, alert summary
