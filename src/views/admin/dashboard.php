<!-- Hero Section -->
<div class="hero-section">
    <div class="container">
        <div class="row">
            <div class="col-lg-12 text-center">
                <h1 class="display-4 fw-bold text-white mb-4">
                    <i class="bi bi-speedometer2 me-3"></i>Admin Dashboard
                </h1>
                <p class="lead text-white-50">Welcome back, <?= htmlspecialchars($user['full_name']) ?>!</p>
            </div>
        </div>
    </div>
</div>

<!-- Dashboard Content -->
<div class="container my-5">
    <div class="row g-4">
        <!-- Time Slots Management -->
        <div class="col-md-6 col-lg-4">
            <div class="card dashboard-card h-100">
                <div class="card-body text-center">
                    <div class="dashboard-icon text-primary mb-3">
                        <i class="bi bi-calendar-check" style="font-size: 3rem;"></i>
                    </div>
                    <h5 class="card-title">Time Slots</h5>
                    <p class="card-text text-muted">Manage available appointment time slots</p>
                    <a href="/admin/timeslots" class="btn btn-primary">
                        <i class="bi bi-gear me-2"></i>Manage Slots
                    </a>
                </div>
            </div>
        </div>

        <!-- Appointments Management -->
        <div class="col-md-6 col-lg-4">
            <div class="card dashboard-card h-100">
                <div class="card-body text-center">
                    <div class="dashboard-icon text-success mb-3">
                        <i class="bi bi-people" style="font-size: 3rem;"></i>
                    </div>
                    <h5 class="card-title">Appointments</h5>
                    <p class="card-text text-muted">Review and manage appointment requests</p>
                    <a href="/admin/appointments" class="btn btn-success">
                        <i class="bi bi-list-check me-2"></i>View Requests
                    </a>
                </div>
            </div>
        </div>

        <!-- Users Management -->
        <div class="col-md-6 col-lg-4">
            <div class="card dashboard-card h-100">
                <div class="card-body text-center">
                    <div class="dashboard-icon text-info mb-3">
                        <i class="bi bi-person-lines-fill" style="font-size: 3rem;"></i>
                    </div>
                    <h5 class="card-title">Users</h5>
                    <p class="card-text text-muted">Manage registered users</p>
                    <a href="/admin/users" class="btn btn-info">
                        <i class="bi bi-people me-2"></i>View Users
                    </a>
                </div>
            </div>
        </div>
    </div>

    <!-- Quick Stats -->
    <div class="row mt-5">
        <div class="col-12">
            <div class="card">
                <div class="card-header">
                    <h5 class="mb-0"><i class="bi bi-graph-up me-2"></i>Quick Overview</h5>
                </div>
                <div class="card-body">
                    <div class="row text-center">
                        <div class="col-md-4">
                            <div class="stat-item">
                                <h3 class="text-primary">12</h3>
                                <p class="text-muted">Available Slots</p>
                            </div>
                        </div>
                        <div class="col-md-4">
                            <div class="stat-item">
                                <h3 class="text-warning">5</h3>
                                <p class="text-muted">Pending Requests</p>
                            </div>
                        </div>
                        <div class="col-md-4">
                            <div class="stat-item">
                                <h3 class="text-success">23</h3>
                                <p class="text-muted">Total Users</p>
                            </div>
                        </div>
                    </div>
                </div>
            </div>
        </div>
    </div>
</div>

<style>
.dashboard-card {
    transition: transform 0.2s ease-in-out;
    border: none;
    box-shadow: 0 4px 6px rgba(0, 0, 0, 0.1);
}

.dashboard-card:hover {
    transform: translateY(-5px);
    box-shadow: 0 8px 15px rgba(0, 0, 0, 0.2);
}

.stat-item {
    padding: 1.5rem 0;
}

.stat-item h3 {
    font-size: 2.5rem;
    font-weight: bold;
    margin-bottom: 0.5rem;
}
</style>
