<!-- My Appointments -->
<div class="container my-5">
    <div class="row">
        <div class="col-12">
            <h2><i class="bi bi-calendar-check me-2"></i>My Appointments</h2>
            <p class="text-muted">View and manage your scheduled appointments.</p>
        </div>
    </div>

    <?php if (isset($_GET['success'])): ?>
        <div class="alert alert-success alert-dismissible fade show">
            <i class="bi bi-check-circle me-2"></i>Appointment booked successfully!
            <button type="button" class="btn-close" data-bs-dismiss="alert"></button>
        </div>
    <?php endif; ?>

    <!-- Quick Actions -->
    <div class="row mb-4">
        <div class="col-12">
            <div class="d-flex gap-2">
                <a href="/book" class="btn btn-primary">
                    <i class="bi bi-plus-circle me-2"></i>Book New Appointment
                </a>
                <a href="/dashboard" class="btn btn-outline-secondary">
                    <i class="bi bi-arrow-left me-2"></i>Back to Dashboard
                </a>
            </div>
        </div>
    </div>

    <!-- Appointments List -->
    <div class="row">
        <div class="col-12">
            <?php if (empty($appointments)): ?>
                <div class="card">
                    <div class="card-body text-center py-5">
                        <i class="bi bi-calendar-x text-muted" style="font-size: 3rem;"></i>
                        <h5 class="text-muted mt-3">No appointments scheduled</h5>
                        <p class="text-muted">Book your first appointment to get started.</p>
                        <a href="/book" class="btn btn-primary">
                            <i class="bi bi-plus-circle me-2"></i>Book Appointment
                        </a>
                    </div>
                </div>
            <?php else: ?>
                <?php 
                $upcomingAppointments = array_filter($appointments, fn($a) => 
                    strtotime($a['date'] . ' ' . $a['start_time']) >= time() && $a['status'] === 'approved'
                );
                $pastAppointments = array_filter($appointments, fn($a) => 
                    strtotime($a['date'] . ' ' . $a['start_time']) < time() || $a['status'] !== 'approved'
                );
                ?>

                <!-- Upcoming Appointments -->
                <?php if (!empty($upcomingAppointments)): ?>
                    <div class="card mb-4">
                        <div class="card-header">
                            <h5 class="mb-0 text-success">
                                <i class="bi bi-calendar-check me-2"></i>Upcoming Appointments
                            </h5>
                        </div>
                        <div class="card-body">
                            <?php foreach ($upcomingAppointments as $appointment): ?>
                                <div class="appointment-card border rounded p-3 mb-3">
                                    <div class="row align-items-center">
                                        <div class="col-md-8">
                                            <h6 class="mb-1">
                                                <i class="bi bi-calendar-event me-2 text-success"></i>
                                                <?= date('l, F j, Y', strtotime($appointment['date'])) ?>
                                            </h6>
                                            <p class="mb-1">
                                                <i class="bi bi-clock me-2"></i>
                                                <?= date('g:i A', strtotime($appointment['start_time'])) ?> - 
                                                <?= date('g:i A', strtotime($appointment['end_time'])) ?>
                                            </p>
                                            <?php if (!empty($appointment['description'])): ?>
                                                <p class="text-muted mb-0">
                                                    <i class="bi bi-info-circle me-2"></i>
                                                    <?= htmlspecialchars($appointment['description']) ?>
                                                </p>
                                            <?php endif; ?>
                                        </div>
                                        <div class="col-md-4 text-md-end">
                                            <span class="badge bg-success fs-6 mb-2">Confirmed</span><br>
                                            <small class="text-muted">
                                                Booked: <?= date('M j, g:i A', strtotime($appointment['created_at'])) ?>
                                            </small>
                                        </div>
                                    </div>
                                </div>
                            <?php endforeach; ?>
                        </div>
                    </div>
                <?php endif; ?>

                <!-- Past/Pending Appointments -->
                <?php if (!empty($pastAppointments)): ?>
                    <div class="card">
                        <div class="card-header">
                            <h5 class="mb-0 text-muted">
                                <i class="bi bi-clock-history me-2"></i>Previous & Pending Appointments
                            </h5>
                        </div>
                        <div class="card-body">
                            <div class="table-responsive">
                                <table class="table table-hover">
                                    <thead>
                                        <tr>
                                            <th>Date & Time</th>
                                            <th>Details</th>
                                            <th>Status</th>
                                            <th>Booked</th>
                                        </tr>
                                    </thead>
                                    <tbody>
                                        <?php foreach ($pastAppointments as $appointment): ?>
                                            <tr>
                                                <td>
                                                    <strong><?= date('M j, Y', strtotime($appointment['date'])) ?></strong><br>
                                                    <span class="text-muted">
                                                        <?= date('g:i A', strtotime($appointment['start_time'])) ?> - 
                                                        <?= date('g:i A', strtotime($appointment['end_time'])) ?>
                                                    </span>
                                                </td>
                                                <td>
                                                    <?php if (!empty($appointment['description'])): ?>
                                                        <?= htmlspecialchars($appointment['description']) ?>
                                                    <?php else: ?>
                                                        <span class="text-muted">General consultation</span>
                                                    <?php endif; ?>
                                                </td>
                                                <td>
                                                    <?php 
                                                    $statusClasses = [
                                                        'pending' => 'bg-warning text-dark',
                                                        'approved' => 'bg-success',
                                                        'cancelled' => 'bg-danger'
                                                    ];
                                                    $statusClass = $statusClasses[$appointment['status']] ?? 'bg-secondary';
                                                    ?>
                                                    <span class="badge <?= $statusClass ?>">
                                                        <?= ucfirst($appointment['status']) ?>
                                                    </span>
                                                </td>
                                                <td>
                                                    <small class="text-muted">
                                                        <?= date('M j, g:i A', strtotime($appointment['created_at'])) ?>
                                                    </small>
                                                </td>
                                            </tr>
                                        <?php endforeach; ?>
                                    </tbody>
                                </table>
                            </div>
                        </div>
                    </div>
                <?php endif; ?>
            <?php endif; ?>
        </div>
    </div>
</div>

<style>
.appointment-card {
    background: linear-gradient(135deg, #f8f9fa 0%, #e9ecef 100%);
    border-left: 4px solid #28a745 !important;
}

.appointment-card:hover {
    box-shadow: 0 4px 8px rgba(0,0,0,0.1);
    transform: translateY(-1px);
    transition: all 0.2s ease-in-out;
}
</style>
